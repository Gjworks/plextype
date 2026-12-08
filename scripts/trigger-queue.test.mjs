// queue: true로 등록한 트리거 핸들러가 작업 큐로 넘어가고, 큐에서 같은 핸들러로 실행되는지 확인한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function loadHub({ core = {}, installed = [], project = {}, handlers = {}, enqueue }) {
  const source = readFileSync(new URL('../src/core/utils/trigger/triggerHub.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const logs = [];
  const exports = {};
  const log = Object.fromEntries(['info', 'warn', 'error'].map(level => [level, (event, fields) => logs.push([level, event, fields])]));
  new Function('require', 'exports', compiled)(name => ({
    '@/core/res/config/trigger.json': { __esModule: true, default: core },
    './triggerHandler': {},
    '@extensions/triggerRegistry': { triggerConfig: project, triggerHandlers: handlers },
    '@/packages/installedTriggers': { installedTriggers: installed },
    '@/core/utils/log/logger': { log },
    '@/core/utils/job/define': { defineJob: definition => definition },
    '@/core/utils/job/queue': { enqueueJob: enqueue },
  })[name] ?? (() => { throw new Error(`Unexpected dependency: ${name}`); })(), exports);
  return { ...exports, logs };
}

test('a queued registration is enqueued with JSON-safe data and run later by name', async () => {
  const ran = [];
  const queued = [];
  async function notifyOwner(data, context) { ran.push([data, context]); }
  const hub = loadHub({
    installed: [{ 'comment.saved': [{ handler: notifyOwner, queue: true, map: { text: 'data.content' } }] }],
    project: { 'comment.saved': [{ handler: 'inline', map: {} }] },
    handlers: { inline: async (_data, context) => { ran.push(['inline', Object.keys(context)]); } },
    enqueue: async (job, payload) => { queued.push([job.name, JSON.parse(JSON.stringify(payload))]); },
  });

  await hub.dispatchTrigger('comment.saved', { args: [new Map()], result: { success: true, data: { content: '안녕' } } });
  // 큐에 넣은 등록은 요청 안에서 실행되지 않고, 나머지는 그대로 실행된다.
  assert.deepEqual(ran, [['inline', ['args', 'result']]]);
  assert.deepEqual(queued, [['trigger.run', { event: 'comment.saved', handler: 'notifyOwner', data: { text: '안녕' }, result: { success: true, data: { content: '안녕' } } }]]);

  await hub.triggerJob.handler(queued[0][1]);
  assert.deepEqual(ran[1], [{ text: '안녕' }, { result: { success: true, data: { content: '안녕' } }, queued: true }]);
});

test('a registration that was removed after enqueueing fails the job', async () => {
  const hub = loadHub({ enqueue: async () => {} });
  await assert.rejects(hub.runQueuedTrigger({ event: 'comment.saved', handler: 'gone', data: {}, result: null }), /not registered/);
});

test('when the queue is unavailable the handler runs inline', async () => {
  const ran = [];
  const hub = loadHub({
    project: { 'user.saved': [{ handler: 'welcome', queue: true }] },
    handlers: { welcome: async () => { ran.push('welcome'); } },
    enqueue: async () => { throw new Error('redis down'); },
  });
  await hub.dispatchTrigger('user.saved', { result: { id: 1 } });
  assert.deepEqual(ran, ['welcome']);
  assert.equal(hub.logs[0][1], 'trigger.enqueue_failed');
});

test('a thrown handler error propagates so the job is retried', async () => {
  const hub = loadHub({
    project: { 'user.saved': [{ handler: 'welcome', queue: true }] },
    handlers: { welcome: async () => { throw new Error('mail server down'); } },
    enqueue: async () => {},
  });
  await assert.rejects(hub.runQueuedTrigger({ event: 'user.saved', handler: 'welcome', data: {}, result: null }), /mail server down/);
});
