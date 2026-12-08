import "server-only";
import { randomUUID } from "node:crypto";
import redis from "@/core/utils/redis/redis";
import { DEFAULT_TIMEOUT_SECONDS, type JobDefinition, type JobEnvelope } from "./define";

// Redis에 두는 네 가지 보관소. 키에는 사이트 이름이 접두사로 붙는다(redis.ts).
// - ready(list): 바로 실행할 작업.
// - delayed(zset, 점수=실행 시각): 지연되었거나 재시도를 기다리는 작업.
// - processing(zset, 점수=기한): 실행 중인 작업. 기한이 지나면 실행하던 서버가 죽은 것으로 보고 ready로 되돌린다.
// - failed(list): 재시도를 다 쓴 작업. 관리자가 다시 실행하거나 지운다.
const READY = "job:ready";
const DELAYED = "job:delayed";
const PROCESSING = "job:processing";
const FAILED = "job:failed";
// 실패 보관함에 남기는 최대 건수. 넘치면 오래된 것부터 버린다.
const FAILED_LIMIT = 500;

export type FailedJob = JobEnvelope & { error: string; failedAt: number };

// 시각이 된 지연 작업과 기한이 지난 실행 중 작업을 ready로 옮기고, ready에서 하나를 꺼내 processing에 넣는다.
// 여러 서버가 동시에 실행해도 한 작업을 한 서버만 가져가도록 한 스크립트로 처리한다.
// 기한이 지나 되돌리는 작업은 실행 횟수를 올린다. 서버를 죽이는 작업이 끝없이 되돌아오지 않게 하기 위함이다.
const CLAIM_SCRIPT = `
local due = redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', ARGV[1], 'LIMIT', 0, 50)
for _, item in ipairs(due) do
  redis.call('ZREM', KEYS[2], item)
  redis.call('LPUSH', KEYS[1], item)
end
local expired = redis.call('ZRANGEBYSCORE', KEYS[3], '-inf', ARGV[1], 'LIMIT', 0, 50)
for _, item in ipairs(expired) do
  redis.call('ZREM', KEYS[3], item)
  local ok, job = pcall(cjson.decode, item)
  if ok and type(job) == 'table' then
    job.attempt = (tonumber(job.attempt) or 0) + 1
    redis.call('LPUSH', KEYS[1], cjson.encode(job))
  end
end
local item = redis.call('RPOP', KEYS[1])
if item then redis.call('ZADD', KEYS[3], ARGV[2], item) end
return item
`;

// 저장된 다음 실행 시각이 지났으면 새 시각으로 바꾸고 1을 돌려준다. 여러 서버 가운데 한 곳만 1을 받는다.
// 처음 보는 예약은 시각만 저장하고 실행하지 않는다. 배포할 때마다 모든 예약이 한꺼번에 실행되지 않게 하기 위함이다.
const SCHEDULE_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if not current then
  redis.call('SET', KEYS[1], ARGV[2])
  return 0
end
if tonumber(current) <= tonumber(ARGV[1]) then
  redis.call('SET', KEYS[1], ARGV[2])
  return 1
end
return 0
`;

const pushReady = (envelope: JobEnvelope) => redis.lpush(READY, JSON.stringify(envelope));

// 작업을 큐에 넣는다. delaySeconds를 주면 그 시간이 지난 뒤에 실행된다. 작업 ID를 돌려준다.
export async function enqueueJob<P>(job: JobDefinition<P>, ...args: P extends void ? [payload?: undefined, options?: { delaySeconds?: number }] : [payload: P, options?: { delaySeconds?: number }]) {
  const [payload, options] = args;
  const envelope: JobEnvelope = { id: randomUUID(), name: job.name, payload: payload ?? null, attempt: 0, enqueuedAt: Date.now() };
  if (options?.delaySeconds && options.delaySeconds > 0) {
    await redis.zadd(DELAYED, Date.now() + options.delaySeconds * 1000, JSON.stringify(envelope));
  } else {
    await pushReady(envelope);
  }
  return envelope.id;
}

export type ClaimedJob = { envelope: JobEnvelope; raw: string };

export async function claimJob(now = Date.now()): Promise<ClaimedJob | null> {
  const raw = await redis.eval(CLAIM_SCRIPT, 3, READY, DELAYED, PROCESSING, now, now + DEFAULT_TIMEOUT_SECONDS * 1000) as string | null;
  if (!raw) return null;
  try {
    return { envelope: JSON.parse(raw) as JobEnvelope, raw };
  } catch {
    // 읽을 수 없는 항목은 다시 돌아오지 않게 버린다.
    await redis.zrem(PROCESSING, raw);
    return null;
  }
}

// 작업이 정한 실행 시간으로 기한을 다시 잡는다.
export const extendJob = (claimed: ClaimedJob, timeoutSeconds: number) => redis.zadd(PROCESSING, Date.now() + timeoutSeconds * 1000, claimed.raw);

export const completeJob = (claimed: ClaimedJob) => redis.zrem(PROCESSING, claimed.raw);

export async function retryJob(claimed: ClaimedJob, delaySeconds: number) {
  await redis.zadd(DELAYED, Date.now() + delaySeconds * 1000, JSON.stringify(claimed.envelope));
  await redis.zrem(PROCESSING, claimed.raw);
}

export async function failJob(claimed: ClaimedJob, error: string) {
  const failed: FailedJob = { ...claimed.envelope, error: error.slice(0, 500), failedAt: Date.now() };
  await redis.lpush(FAILED, JSON.stringify(failed));
  await redis.ltrim(FAILED, 0, FAILED_LIMIT - 1);
  await redis.zrem(PROCESSING, claimed.raw);
}

// 예약의 시각이 되었으면 true. 다음 시각으로 넘기는 일까지 함께 한다.
export async function claimSchedule(name: string, now: number, next: number) {
  return Number(await redis.eval(SCHEDULE_SCRIPT, 1, `job:schedule:${name}`, now, next)) === 1;
}

export async function getQueueStats() {
  const [ready, delayed, processing, failed] = await Promise.all([
    redis.llen(READY), redis.zcard(DELAYED), redis.zcard(PROCESSING), redis.llen(FAILED),
  ]);
  return { ready, delayed, processing, failed };
}

const parseFailed = (raw: string): FailedJob | null => {
  try { return JSON.parse(raw) as FailedJob; } catch { return null; }
};

export async function listFailedJobs(limit = 100) {
  return (await redis.lrange(FAILED, 0, limit - 1)).map(parseFailed).filter((job): job is FailedJob => job !== null);
}

const findFailedRaw = async (jobId: string) => (await redis.lrange(FAILED, 0, -1)).find((raw) => parseFailed(raw)?.id === jobId) ?? null;

// 실패한 작업을 실행 횟수를 0으로 되돌려 다시 큐에 넣는다. 없는 작업이면 false.
export async function requeueFailedJob(jobId: string) {
  const raw = await findFailedRaw(jobId);
  if (!raw) return false;
  const { error: _error, failedAt: _failedAt, ...envelope } = JSON.parse(raw) as FailedJob;
  // 보관함에서 지워진 경우에만 넣는다. 두 관리자가 동시에 눌러도 한 번만 실행된다.
  if (await redis.lrem(FAILED, 1, raw) === 0) return false;
  await pushReady({ ...envelope, attempt: 0 });
  return true;
}

export async function removeFailedJob(jobId: string) {
  const raw = await findFailedRaw(jobId);
  return raw ? (await redis.lrem(FAILED, 1, raw)) > 0 : false;
}
