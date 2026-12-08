// 응답 뒤로 미루거나 정해진 시각에 실행하는 작업의 형식과 재시도·예약 규칙.
// 요청·Redis에 닿지 않는다. 큐에 넣는 쪽은 queue.ts, 꺼내 실행하는 쪽은 worker.ts다.

export type JobContext = {
  // 큐에 넣을 때 정해지는 값. 재시도해도 같다.
  jobId: string;
  // 몇 번째 실행인지. 처음이 1이다.
  attempt: number;
};

export type JobDefinition<P = any> = {
  // "<모듈>.<하는 일>" 형식(예: "notification.push"). 큐에 이 이름이 저장되므로 한 번 정한 뒤에는 바꾸지 않는다.
  name: string;
  // 실패했을 때 다시 실행하는 횟수. 생략하면 3. 0이면 한 번만 실행한다.
  retries?: number;
  // 한 번의 실행에 허용하는 시간(초). 생략하면 300. 이 시간이 지나도록 끝났다는 표시가 없으면 실행하던 서버가 죽은 것으로 보고 다시 큐에 넣는다.
  timeoutSeconds?: number;
  // payload는 JSON으로 저장되므로 Date·FormData·함수를 담지 않는다. 예외를 던지면 실패로 처리된다.
  // 같은 작업이 두 번 실행될 수 있으므로(시간 초과 뒤 재실행) 두 번 실행해도 결과가 같게 만든다.
  handler: (payload: P, context: JobContext) => Promise<void> | void;
};

export const defineJob = <P = void>(definition: JobDefinition<P>) => definition;

export type Schedule =
  // 이 간격(초)마다.
  | { everySeconds: number }
  // 매일 한국 시간으로 이 시각("HH:mm")에.
  | { dailyAt: string };

export type ScheduleDefinition = {
  // 예약의 이름. 다음 실행 시각이 이 이름으로 저장된다.
  name: string;
  schedule: Schedule;
  // 그 시각에 큐에 넣을 작업. payload 없이 실행된다.
  job: JobDefinition<void>;
};

export type JobRegistration = { jobs?: JobDefinition[]; schedules?: ScheduleDefinition[] };

// 패키지는 루트의 jobs.ts에서, 프로젝트는 src/extensions/jobs.ts에서 이 결과를 export default로 내보낸다.
// 예약에 쓴 작업은 jobs에 따로 적지 않아도 등록된다.
export const defineJobs = (registration: JobRegistration) => registration;

// 큐에 저장되는 작업 한 건.
export type JobEnvelope = {
  id: string;
  name: string;
  payload: unknown;
  // 지금까지 시작한 실행 횟수.
  attempt: number;
  enqueuedAt: number;
};

export const DEFAULT_RETRIES = 3;
export const DEFAULT_TIMEOUT_SECONDS = 300;

// 재시도까지 기다리는 시간(초). 30초에서 시작해 실행할 때마다 네 배로 늘리고 한 시간을 넘기지 않는다.
// 외부 서비스 장애가 풀릴 시간을 주되 같은 작업이 큐를 계속 차지하지 않게 한다.
export const retryDelaySeconds = (attempt: number) => Math.min(30 * 4 ** Math.max(0, attempt - 1), 3600);

export type JobOutcome = { type: "retry"; delaySeconds: number } | { type: "fail" };

// attempt번째 실행이 실패했을 때 다시 실행할지, 실패 보관함으로 보낼지.
export function outcomeAfterFailure(definition: Pick<JobDefinition, "retries">, attempt: number): JobOutcome {
  const retries = definition.retries ?? DEFAULT_RETRIES;
  return attempt <= retries ? { type: "retry", delaySeconds: retryDelaySeconds(attempt) } : { type: "fail" };
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// now(밀리초) 뒤에 처음 오는 실행 시각(밀리초).
export function nextRunAt(schedule: Schedule, now: number) {
  if ("everySeconds" in schedule) {
    if (!(schedule.everySeconds > 0)) throw new Error("everySeconds must be positive");
    return now + schedule.everySeconds * 1000;
  }
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(schedule.dailyAt);
  if (!match) throw new Error(`dailyAt must be "HH:mm": ${schedule.dailyAt}`);
  const offsetInDay = (Number(match[1]) * 60 + Number(match[2])) * 60 * 1000;
  // 한국 시간에는 일광 절약 시간이 없으므로 고정 오프셋으로 그날의 자정을 구한다.
  const startOfKstDay = Math.floor((now + KST_OFFSET_MS) / DAY_MS) * DAY_MS - KST_OFFSET_MS;
  const today = startOfKstDay + offsetInDay;
  return today > now ? today : today + DAY_MS;
}

// 같은 이름을 여러 곳이 등록하면 나중 것(프로젝트 확장)을 쓴다. 예약에 쓴 작업도 함께 모은다.
export function mergeJobRegistrations(sources: JobRegistration[]) {
  const jobs = new Map<string, JobDefinition>();
  const schedules = new Map<string, ScheduleDefinition>();
  for (const source of sources) {
    for (const job of source.jobs ?? []) jobs.set(job.name, job);
    for (const schedule of source.schedules ?? []) {
      schedules.set(schedule.name, schedule);
      jobs.set(schedule.job.name, schedule.job);
    }
  }
  return { jobs, schedules: [...schedules.values()] };
}
