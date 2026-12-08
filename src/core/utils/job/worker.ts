// 큐에서 작업을 꺼내 실행하고, 예약의 시각이 되면 작업을 큐에 넣는다.
// 큐와 로그를 인자로 받아 Redis 없이 테스트한다. 실제 큐에 연결해 서버에서 시작하는 쪽은 start.ts다.
import {
  DEFAULT_TIMEOUT_SECONDS, nextRunAt, outcomeAfterFailure,
  type JobDefinition, type JobEnvelope, type ScheduleDefinition,
} from "./define";

export type Claimed = { envelope: JobEnvelope; raw: string };

export type WorkerQueue = {
  claim: () => Promise<Claimed | null>;
  extend: (claimed: Claimed, timeoutSeconds: number) => Promise<unknown>;
  complete: (claimed: Claimed) => Promise<unknown>;
  retry: (claimed: Claimed, delaySeconds: number) => Promise<unknown>;
  fail: (claimed: Claimed, error: string) => Promise<unknown>;
  claimSchedule: (name: string, now: number, next: number) => Promise<boolean>;
  enqueue: (job: JobDefinition<void>) => Promise<unknown>;
};

export type WorkerLog = {
  info: (event: string, fields?: Record<string, unknown>) => void;
  error: (event: string, fields?: Record<string, unknown>) => void;
};

export type WorkerDeps = {
  queue: WorkerQueue;
  jobs: Map<string, JobDefinition>;
  schedules: ScheduleDefinition[];
  log: WorkerLog;
  // 작업이 실행되는 동안의 로그를 작업 이름과 ID로 묶는다.
  withContext: <T>(context: { requestId: string; action: string }, fn: () => T) => T;
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// 큐에서 하나를 꺼내 실행한다. 꺼낸 것이 있었으면 true.
export async function processNextJob({ queue, jobs, log, withContext }: WorkerDeps) {
  const claimed = await queue.claim();
  if (!claimed) return false;
  const { envelope } = claimed;
  const definition = jobs.get(envelope.name);

  // 등록이 사라진 작업(제거한 패키지의 것 등)은 재시도해도 실행할 수 없으므로 바로 실패 보관함으로 보낸다.
  if (!definition) {
    await queue.fail(claimed, "등록되지 않은 작업");
    log.error("job.unregistered", { job: envelope.name, jobId: envelope.id });
    return true;
  }

  // 실행하던 서버가 죽어 되돌아온 작업은 실행 횟수가 이미 올라 있다. 허용 횟수를 넘겼으면 실행하지 않는다.
  if (envelope.attempt > 0 && outcomeAfterFailure(definition, envelope.attempt).type === "fail") {
    await queue.fail(claimed, "실행 시간 초과가 반복됨");
    log.error("job.failed", { job: envelope.name, jobId: envelope.id, attempt: envelope.attempt, reason: "timeout" });
    return true;
  }

  const attempt = envelope.attempt + 1;
  if (definition.timeoutSeconds && definition.timeoutSeconds !== DEFAULT_TIMEOUT_SECONDS) await queue.extend(claimed, definition.timeoutSeconds);

  await withContext({ requestId: envelope.id, action: `job:${envelope.name}` }, async () => {
    try {
      await definition.handler(envelope.payload, { jobId: envelope.id, attempt });
      await queue.complete(claimed);
    } catch (error) {
      const outcome = outcomeAfterFailure(definition, attempt);
      const next = { ...claimed, envelope: { ...envelope, attempt } };
      if (outcome.type === "retry") {
        await queue.retry(next, outcome.delaySeconds);
        log.error("job.retry_scheduled", { attempt, delaySeconds: outcome.delaySeconds, error });
      } else {
        await queue.fail(next, messageOf(error));
        log.error("job.failed", { attempt, error });
      }
    }
  });
  return true;
}

// 시각이 된 예약의 작업을 큐에 넣는다. 예약 하나의 오류가 다른 예약을 막지 않는다.
export async function runDueSchedules({ queue, schedules, log }: Pick<WorkerDeps, "queue" | "schedules" | "log">, now = Date.now()) {
  for (const schedule of schedules) {
    try {
      if (await queue.claimSchedule(schedule.name, now, nextRunAt(schedule.schedule, now))) {
        await queue.enqueue(schedule.job);
        log.info("job.scheduled", { schedule: schedule.name, job: schedule.job.name });
      }
    } catch (error) {
      log.error("job.schedule_failed", { schedule: schedule.name, error });
    }
  }
}
