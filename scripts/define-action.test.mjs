// defineAction과 defineApi의 처리 순서와 응답 형식을 인증·Redis 없이 확인한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';

const require = createRequire(import.meta.url);

function load(file, mocks = {}) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)(name => {
    if (name === 'server-only') return {};
    if (name in mocks) return mocks[name];
    if (name === 'zod' || name.startsWith('node:')) return require(name);
    throw new Error(`Unexpected dependency: ${name}`);
  }, exports);
  return exports;
}

const { z } = require('zod');
const pipeline = load('src/core/action/pipeline.ts');
const member = { id: 7, accountId: 'member', isAdmin: false, groups: [] };
const admin = { id: 1, accountId: 'admin', isAdmin: true, groups: [] };

// 요청마다 바꿔 끼우는 상태. viewer는 로그인한 사람, allowed는 요청 제한 통과 여부다.
function setup(state = {}) {
  const calls = [];
  const triggers = [];
  const audits = [];
  const permission = { can: async (viewer, key) => viewer.isAdmin || (state.granted ?? []).includes(key) };
  const logger = { log: { error: () => {} }, runWithLogContext: (context, fn) => { contexts.push(context); return fn(); } };
  const contexts = [];
  // 본인 재확인(src/core/utils/auth/reverify.ts). state.reverify가 true면 관리자의 본인 확인이 오래된 것으로 본다.
  // state.confirmedSecondsAgo는 마지막 본인 확인 뒤 지난 시간(초)이며, confirmIdentity의 within과 견준다.
  const stale = () => { throw new pipeline.ActionError('본인 확인이 필요합니다.', { status: 403, code: 'REVERIFY_REQUIRED' }); };
  const reverify = {
    assertAdminVerified: async () => { if (state.reverify) stale(); },
    assertIdentityConfirmed: async (subject, rule) => { identityChecks.push([subject.id, rule]); if ((state.confirmedSecondsAgo ?? 0) > rule.within) stale(); },
  };
  const identityChecks = [];
  const rateLimit = { consumeRateLimit: async (scope, subject) => { calls.push([scope, subject]); return { allowed: state.allowed ?? true, retryAfter: 30 }; } };
  const action = load('src/core/action/defineAction.ts', {
    'next/navigation': { unstable_rethrow: error => { if (error?.digest?.startsWith('NEXT_')) throw error; } },
    '@/core/utils/auth/rateLimit': rateLimit,
    '@/core/utils/auth/reverify': reverify,
    '@/core/utils/audit/audit': { recordAudit: async entry => { audits.push(entry); } },
    '@/core/utils/log/logger': logger,
    '@/core/utils/permission/can': permission,
    '@/core/utils/trigger/hookHub': { runGuards: async (event, payload) => state.guard?.(event, payload) ?? null },
    '@/core/utils/trigger/triggerHub': { dispatchTrigger: async (event, context) => { triggers.push([event, context]); } },
    './pipeline': pipeline,
    './viewer': { getViewer: async () => state.viewer ?? null, getClientIp: async () => state.ip ?? null },
  });
  const api = load('src/core/action/defineApi.ts', {
    'next/server': { NextResponse: { json: (body, init) => Response.json(body, init) } },
    '@/core/utils/auth/rateLimit': rateLimit,
    '@/core/utils/auth/reverify': reverify,
    '@/core/utils/log/logger': logger,
    '@/core/utils/permission/can': permission,
    '@/core/utils/auth/jwtAuth': { verify: async token => (token === 'valid' ? state.viewer : null) },
    '@/modules/user/actions/apiToken.query': {
      readBearerToken: header => /^Bearer\s+(\S+)$/i.exec(header || '')?.[1] ?? null,
      verifyApiToken: async (token, scope) => (token === 'pxt_ok' && scope === 'store:download' ? { userId: 7, tokenName: 't', accountName: 'm' } : null),
    },
    './pipeline': pipeline,
  });
  return { ...action, ...api, calls, triggers, audits, contexts, identityChecks };
}

const request = (url, init = {}) => {
  const req = new Request(url, init);
  req.nextUrl = new URL(url);
  req.cookies = { get: name => (name === 'accessToken' && init.cookie ? { value: init.cookie } : undefined) };
  return req;
};
const quiet = async fn => {
  const original = console.error; console.error = () => {};
  try { return await fn(); } finally { console.error = original; }
};

test('FormData becomes a plain object and repeated names become arrays', () => {
  const form = new FormData();
  form.append('title', 'a'); form.append('tag', 'x'); form.append('tag', 'y');
  assert.deepEqual(pipeline.toPlainInput(form), { title: 'a', tag: ['x', 'y'] });
  assert.deepEqual(pipeline.toPlainInput({ id: 1 }), { id: 1 });
});

test('an action without auth requires login, and admin actions reject members', async () => {
  const handler = async () => ({ success: true, message: 'ok' });
  assert.equal((await setup().defineAction({ name: 't.a', handler })()).message, '로그인이 필요합니다.');
  assert.equal((await setup({ viewer: member }).defineAction({ name: 't.a', auth: 'admin', handler })()).message, '관리자 권한이 필요합니다.');
  assert.equal((await setup({ viewer: admin }).defineAction({ name: 't.a', auth: 'admin', handler })()).success, true);
  assert.equal((await setup().defineAction({ name: 't.a', auth: 'guest', handler })()).success, true);
});

test('admin actions and APIs reject an admin whose identity check is stale, with a code the screen can branch on', async () => {
  let ran = 0;
  const handler = async () => { ran++; return { success: true, message: 'ok' }; };
  const stale = setup({ viewer: admin, reverify: true });
  assert.deepEqual(await stale.defineAction({ name: 't.a', auth: 'admin', handler })(), { success: false, type: 'error', message: '본인 확인이 필요합니다.', code: 'REVERIFY_REQUIRED' });
  const response = await stale.defineApi({ name: 't.api', auth: 'admin', handler })(request('http://localhost/api/t', { cookie: 'valid' }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'REVERIFY_REQUIRED');
  assert.equal(ran, 0);
  // 관리자 규칙이 아닌 액션은 관리자 재확인과 관계없이 실행된다.
  assert.equal((await stale.defineAction({ name: 't.a', handler })()).success, true);
  assert.equal((await setup({ viewer: admin }).defineAction({ name: 't.a', auth: 'admin', handler })()).success, true);
});

test('confirmIdentity admits only a recently confirmed member, for members and admins alike, and never a guest', async () => {
  let ran = 0;
  const handler = async () => { ran++; return { success: true, message: 'ok' }; };
  const rule = { within: 300 };
  const old = setup({ viewer: member, confirmedSecondsAgo: 301 });
  assert.deepEqual(await old.defineAction({ name: 't.pay', confirmIdentity: rule, handler })(), { success: false, type: 'error', message: '본인 확인이 필요합니다.', code: 'REVERIFY_REQUIRED' });
  const response = await old.defineApi({ name: 't.pay', confirmIdentity: rule, handler })(request('http://localhost/api/t', { cookie: 'valid' }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, 'REVERIFY_REQUIRED');
  assert.equal(ran, 0);
  // 요청 제한보다 먼저 판정해, 거절된 요청이 횟수를 쓰지 않는다.
  assert.equal((await old.defineAction({ name: 't.pay', confirmIdentity: rule, rateLimit: { limit: 1, window: 60 }, handler })()).code, 'REVERIFY_REQUIRED');
  assert.equal(old.calls.length, 0);

  const recent = setup({ viewer: member, confirmedSecondsAgo: 120 });
  assert.equal((await recent.defineAction({ name: 't.pay', confirmIdentity: rule, handler })()).success, true);
  assert.deepEqual(recent.identityChecks, [[member.id, rule]]);
  assert.equal((await setup({ viewer: admin, confirmedSecondsAgo: 301 }).defineAction({ name: 't.pay', auth: 'admin', confirmIdentity: rule, handler })()).code, 'REVERIFY_REQUIRED');

  const guest = setup();
  assert.equal((await guest.defineAction({ name: 't.pay', auth: 'guest', confirmIdentity: rule, handler })()).message, '로그인이 필요합니다.');
  assert.equal((await guest.defineApi({ name: 't.pay', auth: { token: 'store:download' }, confirmIdentity: rule, handler })(
    request('http://localhost/api/t', { headers: { authorization: 'Bearer pxt_ok' } }))).status, 401);
  assert.equal(ran, 1);
});

test('input is validated before the handler runs, with one message per field', async () => {
  let ran = false;
  const action = setup({ viewer: member }).defineAction({
    name: 't.save',
    input: z.object({ documentId: z.coerce.number().int().positive(), content: z.string().min(1, '내용을 입력해주세요.') }),
    handler: async ({ input, viewer }) => { ran = true; return { success: true, message: 'ok', data: { ...input, by: viewer.id } }; },
  });
  const bad = new FormData(); bad.append('documentId', '3'); bad.append('content', '');
  assert.deepEqual(await action(bad), { success: false, type: 'error', message: '내용을 입력해주세요.', code: 'INVALID_INPUT', fieldErrors: { content: '내용을 입력해주세요.' } });
  assert.equal(ran, false);
  const good = new FormData(); good.append('documentId', '3'); good.append('content', 'hi');
  assert.deepEqual((await action(good)).data, { documentId: 3, content: 'hi', by: 7 });
});

test('ActionError reaches the user; other errors are hidden; redirects pass through', async () => {
  const { defineAction } = setup({ viewer: member });
  const failing = defineAction({ name: 't.a', handler: async () => { throw new pipeline.ActionError('이미 처리되었습니다.'); } });
  assert.equal((await failing()).message, '이미 처리되었습니다.');
  const broken = defineAction({ name: 't.a', handler: async () => { throw new Error('connection refused at 10.0.0.5'); } });
  assert.equal((await quiet(() => broken())).message, pipeline.INTERNAL_ERROR_MESSAGE);
  const redirecting = defineAction({ name: 't.a', handler: async () => { throw Object.assign(new Error('redirect'), { digest: 'NEXT_REDIRECT;/x' }); } });
  await assert.rejects(redirecting(), { digest: 'NEXT_REDIRECT;/x' });
});

test('rate limits count per member, fall back to IP for guests, and block unknown clients', async () => {
  const handler = async () => ({ success: true, message: 'ok' });
  const rateLimit = { limit: 1, window: 60 };
  const logged = setup({ viewer: member });
  await logged.defineAction({ name: 't.a', rateLimit, handler })();
  assert.deepEqual(logged.calls, [['action:t.a', 'user:7']]);
  const guest = setup({ ip: '1.2.3.4' });
  await guest.defineAction({ name: 't.a', auth: 'guest', rateLimit, handler })();
  assert.deepEqual(guest.calls, [['action:t.a', 'ip:1.2.3.4']]);
  assert.equal((await setup().defineAction({ name: 't.a', auth: 'guest', rateLimit, handler })()).success, false);
  assert.equal((await setup({ viewer: member, allowed: false }).defineAction({ name: 't.a', rateLimit, handler })()).success, false);
});

test('a guard registered under the action name can block it, and success fires the trigger of the same name', async () => {
  const handler = async ({ input }) => ({ success: true, message: 'ok', data: input });
  const blocked = setup({ viewer: member, guard: (event, { input }) => (event === 't.save' && input.title === 'spam' ? { success: false, type: 'error', message: '차단되었습니다.' } : null) });
  const action = blocked.defineAction({ name: 't.save', input: z.object({ title: z.string() }), handler });
  assert.equal((await action({ title: 'spam' })).message, '차단되었습니다.');
  assert.deepEqual(blocked.triggers, []);
  assert.equal((await action({ title: 'ok' })).success, true);
  assert.equal(blocked.triggers.length, 1);
  assert.equal(blocked.triggers[0][0], 't.save');
  assert.deepEqual(blocked.triggers[0][1].args, [{ title: 'ok' }]);
  assert.equal(blocked.triggers[0][1].viewer.id, 7);

  const failing = setup({ viewer: member });
  await failing.defineAction({ name: 't.save', handler: async () => ({ success: false, message: 'no' }) })();
  assert.deepEqual(failing.triggers, []);
});

test('audit records successful runs only, with the actor and either the input or a custom entry', async () => {
  const env = setup({ viewer: admin });
  const input = z.object({ id: z.coerce.number(), password: z.string().optional() });
  await env.defineAction({ name: 'user.suspend', auth: 'admin', audit: true, input, handler: async () => ({ success: true, message: 'ok' }) })({ id: 3 });
  await env.defineAction({ name: 'user.suspend', auth: 'admin', audit: true, input, handler: async () => ({ success: false, message: 'no' }) })({ id: 3 });
  await env.defineAction({ name: 'user.remove', auth: 'admin', input,
    audit: ({ input, result }) => ({ targetType: 'user', targetId: input.id, summary: result.message }),
    handler: async () => ({ success: true, message: '삭제했습니다.' }) })({ id: 4 });
  assert.deepEqual(env.audits, [
    { metadata: { input: { id: 3 } }, action: 'user.suspend', actor: { id: 1, accountId: 'admin' } },
    { targetType: 'user', targetId: 4, summary: '삭제했습니다.', action: 'user.remove', actor: { id: 1, accountId: 'admin' } },
  ]);
  assert.equal(env.contexts[0].action, 'user.suspend');
  assert.match(env.contexts[0].requestId, /^[0-9a-f-]{36}$/);
});

test('a permission rule admits only members who were granted it, and admins', async () => {
  const handler = async () => ({ success: true, message: 'ok' });
  const auth = { permission: 'store.review' };
  assert.equal((await setup().defineAction({ name: 't.review', auth, handler })()).message, '로그인이 필요합니다.');
  assert.equal((await setup({ viewer: member }).defineAction({ name: 't.review', auth, handler })()).message, '이 기능을 사용할 권한이 없습니다.');
  assert.equal((await setup({ viewer: member, granted: ['store.review'] }).defineAction({ name: 't.review', auth, handler })()).success, true);
  assert.equal((await setup({ viewer: admin }).defineAction({ name: 't.review', auth, handler })()).success, true);
  const GET = setup({ viewer: member }).defineApi({ name: 't.review', auth, handler: async () => 1 });
  assert.equal((await GET(request('http://x/api', { cookie: 'valid' }))).status, 403);
});

test('an API wraps data, reads query or JSON by method, and maps failures to status codes', async () => {
  const { defineApi } = setup({ viewer: member });
  const GET = defineApi({ name: 't.list', input: z.object({ page: z.coerce.number().default(1) }), handler: async ({ input, params }) => ({ page: input.page, id: params.id }) });
  const ok = await GET(request('http://x/api?page=2', { cookie: 'valid' }), { params: Promise.resolve({ id: 'a' }) });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { success: true, type: 'success', message: '', data: { page: 2, id: 'a' } });

  const unauthorized = await GET(request('http://x/api'));
  assert.equal(unauthorized.status, 401);
  assert.equal((await unauthorized.json()).code, 'UNAUTHORIZED');

  const POST = defineApi({ name: 't.save', input: z.object({ title: z.string().min(1, '제목을 입력해주세요.') }), handler: async ({ input }) => input });
  const post = (body, headers = {}) => POST(request('http://x/api', { method: 'POST', body, headers: { authorization: 'Bearer valid', ...headers } }));
  assert.deepEqual((await (await post(JSON.stringify({ title: 'a' }))).json()).data, { title: 'a' });
  const invalid = await post(JSON.stringify({ title: '' }));
  assert.equal(invalid.status, 422);
  assert.deepEqual((await invalid.json()).fieldErrors, { title: '제목을 입력해주세요.' });
  assert.equal((await post('{')).status, 400);

  const broken = defineApi({ name: 't.x', handler: async () => { throw new Error('secret detail'); } });
  const failed = await quiet(() => broken(request('http://x/api', { cookie: 'valid' })));
  assert.equal(failed.status, 500);
  assert.ok(!JSON.stringify(await failed.json()).includes('secret detail'));
});

test('token APIs accept only a token with the scope, and rate-limited APIs answer 429 with Retry-After', async () => {
  const handler = async ({ token }) => token.userId;
  const DOWNLOAD = setup().defineApi({ name: 't.download', auth: { token: 'store:download' }, handler });
  assert.equal((await DOWNLOAD(request('http://x/api', { headers: { authorization: 'Bearer pxt_ok' } }))).status, 200);
  assert.equal((await DOWNLOAD(request('http://x/api', { headers: { authorization: 'Bearer pxt_other' } }))).status, 401);
  assert.equal((await DOWNLOAD(request('http://x/api'))).status, 401);

  const limited = setup({ allowed: false }).defineApi({ name: 't.download', auth: { token: 'store:download' }, rateLimit: { limit: 1, window: 60 }, handler });
  const response = await limited(request('http://x/api', { headers: { authorization: 'Bearer pxt_ok' } }));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '30');
});
