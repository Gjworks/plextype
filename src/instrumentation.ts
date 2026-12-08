// Next.js가 서버 프로세스를 띄울 때 한 번 부른다. 요청과 무관하게 돌아야 하는 일을 여기서 시작한다.
export async function register() {
  // 작업 실행은 Node.js 서버에서만 한다. 빌드 중에는 Redis에 연결하지 않는다.
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  // 작업 실행을 다른 인스턴스에 맡기는 서버는 JOB_WORKER=off로 끈다. 끈 서버도 작업을 큐에 넣을 수는 있다.
  if (process.env.JOB_WORKER === "off") return;
  const { startJobWorker } = await import("@/core/utils/job/start");
  startJobWorker();
}
