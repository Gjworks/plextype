import "server-only";
import extensionJobs from "@extensions/jobs";
import { installedJobs } from "@/packages/installedJobs";
import { log, runWithLogContext } from "@/core/utils/log/logger";
import { coreJobs } from "./coreJobs";
import { mergeJobRegistrations } from "./define";
import { claimJob, claimSchedule, completeJob, enqueueJob, extendJob, failJob, retryJob } from "./queue";
import { processNextJob, runDueSchedules, type WorkerDeps } from "./worker";

// 큐가 비었을 때 다시 확인하기까지 기다리는 시간. 짧을수록 작업이 빨리 시작되지만 Redis 호출이 늘어난다.
const IDLE_POLL_MS = 1000;
// 예약을 확인하는 간격. 예약의 실행 시각은 이만큼 늦어질 수 있다.
const SCHEDULE_POLL_MS = 15000;
// Redis에 닿지 못했을 때 다시 시도하기까지 기다리는 시간.
const ERROR_BACKOFF_MS = 5000;

// 코어, 쉬운 설치 패키지, 프로젝트 확장 순서로 합친다.
export const getJobRegistry = () => mergeJobRegistrations([coreJobs, ...installedJobs, extensionJobs]);

const globalForWorker = globalThis as unknown as { plextypeJobWorker?: boolean };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// 이 서버 프로세스에서 작업 실행을 시작한다. instrumentation.ts가 서버가 뜰 때 한 번 부른다.
// 작업은 한 번에 하나씩 실행한다. 서버 인스턴스가 여럿이면 인스턴스 수만큼 동시에 실행된다.
export function startJobWorker() {
  // 개발 서버가 모듈을 다시 불러와도 한 프로세스에 하나만 돌게 한다.
  if (globalForWorker.plextypeJobWorker) return;
  globalForWorker.plextypeJobWorker = true;

  const { jobs, schedules } = getJobRegistry();
  const deps: WorkerDeps = {
    jobs,
    schedules,
    log,
    withContext: runWithLogContext,
    queue: {
      claim: () => claimJob(),
      extend: extendJob,
      complete: completeJob,
      retry: retryJob,
      fail: failJob,
      claimSchedule,
      enqueue: (job) => enqueueJob(job),
    },
  };

  const loop = async () => {
    let lastScheduleCheck = 0;
    for (;;) {
      try {
        if (Date.now() - lastScheduleCheck >= SCHEDULE_POLL_MS) {
          lastScheduleCheck = Date.now();
          await runDueSchedules(deps);
        }
        if (!await processNextJob(deps)) await sleep(IDLE_POLL_MS);
      } catch (error) {
        log.error("job.worker_error", { error });
        await sleep(ERROR_BACKOFF_MS);
      }
    }
  };
  void loop();
  log.info("job.worker_started", { jobs: jobs.size, schedules: schedules.length });
}
