// wrapAction이 인자와 결과를 바꾸지 않고 guard·감사 로그·트리거를 붙이는지 확인한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function load({ guards = {} } = {}) {
  const source = readFileSync(new URL('../src/core/action/wrapAction.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const calls = { audit: [], triggers: [], viewer: 0 };
  const exports = {};
  new Function('require', 'exports', compiled)(name => ({
    'server-only': {},
    'node:crypto': { randomUUID: () => 'request-1' },
    '@/core/utils/audit/audit': { recordAudit: async entry => { calls.audit.push(entry); } },
    '@/core/utils/log/logger': { runWithLogContext: (_context, fn) => fn() },
    '@/core/utils/trigger/hookHub': {
      hasGuards: event => event in guards,
      runGuards: async (event, payload) => guards[event](payload),
    },
    '@/core/utils/trigger/triggerHub': { dispatchTrigger: async (event, context) => { calls.triggers.push([event, context]); } },
    './viewer': { getViewer: async () => { calls.viewer += 1; return { id: 7, isAdmin: false }; } },
  })[name] ?? (() => { throw new Error(`Unexpected dependency: ${name}`); })(), exports);
  return { wrapAction: exports.wrapAction, calls };
}

test('arguments and the result pass through; success runs the audit and the trigger', async () => {
  const { wrapAction, calls } = load();
  const action = wrapAction('posts.removePostsAdmin', async (id, mid) => ({ success: true, message: `${mid}/${id}` }), { audit: true });
  assert.deepEqual(await action(3, 'blog'), { success: true, message: 'blog/3' });
  assert.deepEqual(calls.audit, [{ action: 'posts.removePostsAdmin' }]);
  assert.deepEqual(calls.triggers, [['posts.removePostsAdmin', { args: [3, 'blog'], result: { success: true, message: 'blog/3' } }]]);
  // guard가 없으면 로그인 확인을 하지 않는다.
  assert.equal(calls.viewer, 0);
});

test('a failed result leaves no audit entry and fires no trigger', async () => {
  const { wrapAction, calls } = load();
  const action = wrapAction('user.upsertGroup', async () => ({ success: false, message: '권한 없음' }), { audit: true });
  assert.deepEqual(await action(), { success: false, message: '권한 없음' });
  assert.deepEqual([calls.audit, calls.triggers], [[], []]);
});

test('a guard rejection stops the action before it runs', async () => {
  let ran = false;
  const rejection = { success: false, type: 'error', message: '점검 중입니다.' };
  const { wrapAction, calls } = load({ guards: { 'user.resetPassword': async ({ args, viewer }) => (args[0] === 'blocked' && viewer.id === 7 ? rejection : null) } });
  const action = wrapAction('user.resetPassword', async () => { ran = true; return { success: true }; });
  assert.deepEqual(await action('blocked'), rejection);
  assert.equal(ran, false);
  assert.deepEqual(await action('ok'), { success: true });
  assert.equal(ran, true);
  assert.equal(calls.triggers.length, 1);
});

test('the audit detail can come from the arguments and the result', async () => {
  const { wrapAction, calls } = load();
  const action = wrapAction('posts.removePostsAdmin', async id => ({ success: true, data: { id } }), {
    audit: ([id], result) => ({ targetType: 'posts', targetId: result.data.id, summary: `게시판 ${id} 삭제` }),
  });
  await action(9);
  assert.deepEqual(calls.audit, [{ targetType: 'posts', targetId: 9, summary: '게시판 9 삭제', action: 'posts.removePostsAdmin' }]);
});

test('an error thrown by the action is not swallowed', async () => {
  const { wrapAction } = load();
  await assert.rejects(wrapAction('x.y', async () => { throw new Error('NEXT_REDIRECT'); })(), /NEXT_REDIRECT/);
});
