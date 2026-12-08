// 작업의 재시도·예약 규칙과 실행기의 처리 순서를 Redis 없이 확인한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function load(file, mocks = {}) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)(name => {
    if (name in mocks) return mocks[name];
    throw new Error(`Unexpected dependency: ${name}`);
  }, exports);
  return exports;
}

const define = load('src/core/utils/job/define.ts');
const worker = load('src/core/utils/job/worker.ts', { './define': define });
const kst = (text) => Date.parse(`${text}+09:00`);

test('retries wait longer each time and stop after the allowed count', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(define.retryDelaySeconds), [30, 120, 480, 1920, 3600]);
  assert.deepEqual(define.outcomeAfterFailure({}, 3), { type: 'retry', delaySeconds: 480 });
  assert.deepEqual(define.outcomeAfterFailure({}, 4), { type: 'fail' });
  assert.deepEqual(define.outcomeAfterFailure({ retries: 0 }, 1), { type: 'fail' });
});

test('daily schedules use Korean time and never return the current instant', () => {
  const daily = { dailyAt: '04:00' };
  assert.equal(define.nextRunAt(daily, kst('2026-12-08T03:59:00')), kst('2026-12-08T04:00:00'));
  assert.equal(define.nextRunAt(daily, kst('2026-12-08T04:00:00')), kst('2026-12-09T04:00:00'));
  assert.equal(define.nextRunAt(daily, kst('2026-12-08T23:30:00')), kst('2026-12-09T04:00:00'));
  assert.equal(define.nextRunAt({ everySeconds: 60 }, 1000), 61000);
  assert.throws(() => define.nextRunAt({ dailyAt: '4am' }, 0));
  assert.throws(() => define.nextRunAt({ everySeconds: 0 }, 0));
});

test('a scheduled job is registered without listing it, and later registrations win by name', () => {
  const prune = define.defineJob({ name: 'audit.prune', handler: () => {} });
  const replaced = define.defineJob({ name: 'mail.send', retries: 9, handler: () => {} });
  const { jobs, schedules } = define.mergeJobRegistrations([
    { jobs: [define.defineJob({ name: 'mail.send', handler: () => {} })], schedules: [{ name: 'nightly', schedule: { dailyAt: '04:00' }, job: prune }] },
    { jobs: [replaced] },
  ]);
  assert.deepEqual([...jobs.keys()].sort(), ['audit.prune', 'mail.send']);
  assert.equal(jobs.get('mail.send'), replaced);
  assert.equal(schedules.length, 1);
});

// 메모리 큐. 실행기가 부른 동작을 순서대로 기록한다.
function setup(envelopes, definitions, schedules = [], due = new Set()) {
  const calls = [];
  const pending = envelopes.map(envelope => ({ envelope, raw: JSON.stringify(envelope) }));
  const deps = {
    jobs: new Map(definitions.map(job => [job.name, job])),
    schedules,
    log: { info: () => {}, error: () => {} },
    withContext: (context, fn) => { calls.push(['context', context.action]); return fn(); },
    queue: {
      claim: async () => pending.shift() ?? null,
      extend: async (_claimed, seconds) => { calls.push(['extend', seconds]); },
      complete: async claimed => { calls.push(['complete', claimed.envelope.id]); },
      retry: async (claimed, delay) => { calls.push(['retry', claimed.envelope.attempt, delay]); },
      fail: async (claimed, error) => { calls.push(['fail', claimed.envelope.attempt, error]); },
      claimSchedule: async name => { if (name === 'broken') throw new Error('redis down'); return due.has(name); },
      enqueue: async job => { calls.push(['enqueue', job.name]); },
    },
  };
  return { deps, calls };
}
const envelope = (name, attempt = 0) => ({ id: 'j1', name, payload: { n: 1 }, attempt, enqueuedAt: 0 });

test('a job that succeeds is completed, with its payload and attempt number passed in', async () => {
  const seen = [];
  const job = define.defineJob({ name: 'mail.send', timeoutSeconds: 60, handler: (payload, context) => { seen.push([payload, context]); } });
  const { deps, calls } = setup([envelope('mail.send')], [job]);
  assert.equal(await worker.processNextJob(deps), true);
  assert.deepEqual(seen, [[{ n: 1 }, { jobId: 'j1', attempt: 1 }]]);
  assert.deepEqual(calls, [['extend', 60], ['context', 'job:mail.send'], ['complete', 'j1']]);
  assert.equal(await worker.processNextJob(deps), false);
});

test('a failing job is retried with backoff, then moved to the failed list with the error', async () => {
  const job = define.defineJob({ name: 'mail.send', retries: 1, handler: () => { throw new Error('smtp refused'); } });
  const first = setup([envelope('mail.send', 0)], [job]);
  await worker.processNextJob(first.deps);
  assert.deepEqual(first.calls.at(-1), ['retry', 1, 30]);
  const second = setup([envelope('mail.send', 1)], [job]);
  await worker.processNextJob(second.deps);
  assert.deepEqual(second.calls.at(-1), ['fail', 2, 'smtp refused']);
});

test('unregistered jobs and jobs that keep timing out fail without running', async () => {
  let ran = false;
  const job = define.defineJob({ name: 'mail.send', retries: 1, handler: () => { ran = true; } });
  const unknown = setup([envelope('removed.job')], [job]);
  await worker.processNextJob(unknown.deps);
  assert.deepEqual(unknown.calls, [['fail', 0, '등록되지 않은 작업']]);
  const stuck = setup([envelope('mail.send', 2)], [job]);
  await worker.processNextJob(stuck.deps);
  assert.equal(ran, false);
  assert.equal(stuck.calls[0][0], 'fail');
});

test('due schedules enqueue their job, and one broken schedule does not block the others', async () => {
  const prune = define.defineJob({ name: 'audit.prune', handler: () => {} });
  const schedules = [
    { name: 'broken', schedule: { everySeconds: 60 }, job: prune },
    { name: 'nightly', schedule: { dailyAt: '04:00' }, job: prune },
    { name: 'not-yet', schedule: { everySeconds: 60 }, job: define.defineJob({ name: 'other', handler: () => {} }) },
  ];
  const { deps, calls } = setup([], [], schedules, new Set(['nightly']));
  await worker.runDueSchedules(deps, 0);
  assert.deepEqual(calls, [['enqueue', 'audit.prune']]);
});
