import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import * as jose from 'jose';
import DOMPurify from 'isomorphic-dompurify';
const require = createRequire(import.meta.url);
const source = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
function load(file, mocks = {}) {
  const compiled = ts.transpileModule(source(file), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)(name => {
    if (name === 'server-only') return {};
    // 감싼 액션의 동작만 본다. 래퍼가 더하는 guard·트리거·감사 로그는 여기서 다루지 않는다.
    if (name === '@/core/action/wrapAction') return { wrapAction: (_name, action) => action };
    if (name in mocks) return mocks[name];
    if (name === '@/core/seo/requestPathname') return load('src/core/seo/requestPathname.ts');
    if (name.startsWith('node:') || ['crypto', 'dayjs', 'nanoid'].includes(name)) return require(name);
    throw new Error(`Unexpected dependency: ${name}`);
  }, exports);
  return exports;
}
const quiet = async fn => {
  const original = console.error; console.error = () => {};
  try { return await fn(); } finally { console.error = original; }
};

test('nested user responses exclude both credential fields and preserve dates', () => {
  const { withoutCredentials } = load('src/core/utils/auth/safeUser.ts');
  const date = new Date();
  const result = withoutCredentials({ password: 'own', refreshToken: 'own', date,
    userGroups: [{ group: { users: [{ user: { id: 7, password: 'other', refreshToken: 'other' } }] } }] });
  assert.equal(result.date, date);
  assert.deepEqual(result.userGroups[0].group.users[0].user, { id: 7 });
  assert.ok(!JSON.stringify(result).includes('password'));
  assert.ok(!JSON.stringify(result).includes('refreshToken'));
});

test('session query never loads other group members', async () => {
  let args;
  const query = load('src/modules/user/actions/user.query.ts', {
    '@utils/db/prisma': { user: { findUnique: async value => { args = value; return null; } } },
  });
  await query.findUserSessionData('member');
  assert.deepEqual(args.include.userGroups, { include: { group: true } });
});

test('all category administrator mutations reject before reaching writes', async () => {
  let writes = 0;
  const api = load('src/modules/posts/actions/category.action.ts', {
    '@/core/utils/auth/requireAdmin': { requireAdmin: async () => { throw new Error('Forbidden'); } },
    'next/cache': {}, './category': new Proxy({}, { get: () => async () => { writes++; } }),
  });
  await quiet(async () => {
    for (const [name, args] of [
      ['getCategoriesAdminAction', [1]], ['addCategoryAdminAction', ['x', null, 1]],
      ['renameCategoryAdminAction', ['1', 'x']], ['removeCategoryAdminAction', ['1']],
      ['saveCategoryTreeAdminAction', [[]]],
    ]) assert.equal((await api[name](...args)).success, false);
  });
  assert.equal(writes, 0);
});

test('group mapping cannot be changed without administrator authority', async () => {
  let writes = 0;
  const api = load('src/modules/user/actions/group.action.ts', {
    '@/core/utils/auth/requireAdmin': { requireAdmin: async () => { throw new Error('Forbidden'); } },
    '@/modules/user/actions/user.action': {}, '@utils/validation/formValidator': {}, './_type': {},
    './group.query': { updateUserGroupQuery: async () => writes++, deleteUserGroupQuery: async () => writes++ },
  });
  await quiet(async () => {
    assert.equal((await api.updateUserGroup(7, [1])).success, false);
    assert.equal((await api.deleteUserGroup(7)).success, false);
  });
  assert.equal(writes, 0);
});

test('forced logout requires admin and rejects wildcard user identifiers', async () => {
  for (const path of ['src/widgets/admin/activeUser/activeUser.ts', 'src/modules/user/admin/widgets/activeUser/activeUser.ts']) {
    let admin = false, revoked = 0, reads = 0;
    const api = load(path, {
      '@/core/utils/auth/requireAdmin': { requireAdmin: async () => { if (!admin) throw new Error('Forbidden'); } },
      '@/core/utils/auth/jwtAuth': { revokeUserSessions: async () => revoked++ },
      '@core/utils/redis/redis': { keys: async () => { reads++; return []; } },
      '@/modules/notification/actions/notification.action': { dispatchNotificationAction: async () => {} },
    });
    await quiet(async () => {
      assert.equal((await api.forceLogout('7')).success, false);
      admin = true;
      assert.equal((await api.forceLogout('*')).success, false);
      assert.equal(reads, 0); assert.equal(revoked, 0);
      assert.equal((await api.forceLogout('7')).success, true);
      assert.equal(revoked, 1);
    });
  }
});

function authHarness() {
  process.env.JWT_SECRET = 'synthetic-regression-key-not-a-secret-000000';
  const store = new Map();
  // 기기 두 대(s1, s2)가 로그인한 회원. 토큰의 sid가 가리키는 세션 줄만 조회 결과에 담긴다.
  const session = id => ({ id, refreshTokenHash: null, expiresAt: new Date(Date.now() + 3600_000) });
  let user = { id: 7, accountId: 'member', nickName: 'Member', password: 'synthetic-hash',
    status: 'active', isAdmin: false, userGroups: [{ groupId: 2 }], sessions: [session('s1'), session('s2')] };
  const refresh = load('src/core/utils/auth/refreshToken.ts');
  const api = load('src/core/utils/auth/jwtAuth.ts', {
    jose,
    '@/core/utils/db/prisma': {
      user: { findUnique: async ({ select }) => ({ ...user, sessions: user.sessions.filter(row => row.id === select?.sessions?.where?.id) }) },
      userSession: { deleteMany: async ({ where }) => {
        user.sessions = user.sessions.filter(row => (where.id ? row.id !== where.id : where.userId !== user.id));
        return {};
      } },
    },
    '@/core/utils/redis/redis': { get: async key => store.get(key) || null,
      set: async (key, value, mode) => { if (mode !== 'NX' || !store.has(key)) store.set(key, value); return 'OK'; } },
    './refreshToken': refresh,
    '@/core/utils/date/timeToSeconds': load('src/core/utils/date/timeToSeconds.ts'),
  });
  return { api, store, user, hash: refresh.hashRefreshToken, session: id => user.sessions.find(row => row.id === id) };
}

test('access lifetime is capped and current DB permissions override JWT claims', async () => {
  const { api, user } = authHarness();
  const token = await api.sign({ id: 7, sid: 's1', isAdmin: true, groups: [1] }, '365d');
  const raw = jose.decodeJwt(token);
  assert.equal(raw.exp - raw.iat, 3600);
  assert.equal((await api.verify(token)).isAdmin, false);
  assert.deepEqual((await api.verify(token)).groups, [2]);
  user.isAdmin = true;
  assert.equal((await api.verify(token)).isAdmin, true);
  user.status = 'blocked';
  assert.equal(await api.verify(token), null);
});

test('logout/force revoke rejects copied access and refresh tokens, including bearer use', async () => {
  const { api, hash, session } = authHarness();
  const payload = { id: 7, sid: 's1', accountId: 'member' };
  const access = await api.sign(payload, '1h');
  const refresh = await api.refresh(payload, '30d');
  session('s1').refreshTokenHash = hash(refresh);
  assert.ok(await api.verify(access)); assert.ok(await api.refreshVerify(refresh));
  await api.revokeUserSessions(7);
  assert.equal(await api.verify(access), null); assert.equal(await api.refreshVerify(refresh), null);
});

test('each device has its own session: logging out one device leaves the other signed in', async () => {
  const { api, hash, session } = authHarness();
  const tokens = {};
  for (const sid of ['s1', 's2']) {
    tokens[sid] = { access: await api.sign({ id: 7, sid }, '1h'), refresh: await api.refresh({ id: 7, sid }, '30d') };
    session(sid).refreshTokenHash = hash(tokens[sid].refresh);
  }
  assert.ok(await api.refreshVerify(tokens.s1.refresh)); assert.ok(await api.refreshVerify(tokens.s2.refresh));
  await api.revokeSession('s1');
  assert.equal(await api.verify(tokens.s1.access), null); assert.equal(await api.refreshVerify(tokens.s1.refresh), null);
  assert.equal((await api.verify(tokens.s2.access)).sid, 's2'); assert.ok(await api.refreshVerify(tokens.s2.refresh));
});

test('tokens need a live session row: no sid, an expired session and a rotated refresh token are rejected', async () => {
  const { api, hash, session } = authHarness();
  await assert.rejects(api.sign({ id: 7 }, '1h'), /Session ID required/);
  const access = await api.sign({ id: 7, sid: 's1' }, '1h');
  const refresh = await api.refresh({ id: 7, sid: 's1' }, '30d');
  session('s1').refreshTokenHash = hash(refresh);
  assert.equal((await api.inspectRefreshToken(refresh)).status, 'valid');
  // 다른 값으로 갱신된 뒤의 옛 토큰은 reused로 구분된다. 갱신 쪽(refreshSession.ts)이 이 판정으로 세션을 끝낸다.
  session('s1').refreshTokenHash = hash('rotated-to-another-token');
  assert.deepEqual(await api.inspectRefreshToken(refresh), { status: 'reused', sessionId: 's1' });
  assert.equal(await api.refreshVerify(refresh), null);
  assert.ok(await api.verify(access));
  session('s1').expiresAt = new Date(Date.now() - 1000);
  assert.equal(await api.verify(access), null);
  assert.equal((await api.inspectRefreshToken(refresh)).status, 'invalid');
});

test('password changes, missing Redis state and refresh hash mismatch fail closed', async () => {
  const { api, user, store, hash, session } = authHarness();
  const access = await api.sign({ id: 7, sid: 's1' }, '1h');
  const refresh = await api.refresh({ id: 7, sid: 's1' }, '30d');
  assert.equal(await api.refreshVerify(refresh), null);
  session('s1').refreshTokenHash = hash(refresh);
  assert.ok(await api.refreshVerify(refresh));
  user.password = 'changed';
  assert.equal(await api.verify(access), null); assert.equal(await api.refreshVerify(refresh), null);
  user.password = 'synthetic-hash'; store.clear();
  assert.equal(await api.verify(access), null);
});

test('refresh cannot cross a logout or password-change boundary during reissuance', async () => {
  const { api, user } = authHarness();
  const access = await api.sign({ id: 7, sid: 's1' }, '1h');
  const old = jose.decodeJwt(access);
  await api.revokeUserSessions(7);
  await assert.rejects(api.sign(old, '1h'), /revoked/);
  const next = jose.decodeJwt(await api.sign({ id: 7, sid: 's1' }, '1h'));
  user.password = 'changed';
  await assert.rejects(api.sign(next, '1h'), /Credentials changed/);
});

test('store rich HTML retains formatting and strips active content and URLs', () => {
  const { sanitizeHtml } = load('src/core/utils/html/sanitizeHtml.ts', { 'isomorphic-dompurify': DOMPurify });
  const result = sanitizeHtml('<h2>Title</h2><p><strong>Text</strong></p><img src="/safe.png" onerror="alert(1)"><script>alert(1)</script><a href="javascript:alert(1)">link</a><svg onload="alert(1)"></svg><iframe srcdoc="evil"></iframe><div style="background:url(https://evil.test)">x</div>');
  assert.match(result, /<h2>Title<\/h2>/); assert.match(result, /<strong>Text<\/strong>/);
  assert.doesNotMatch(result, /onerror|onload|<script|javascript:|<svg|<iframe|style=/);
});

function boardHarness() {
  let permissions = [], board = { status: 'active', config: {} }, cookie;
  const api = load('src/modules/posts/actions/access.ts', {
    'next/headers': { cookies: async () => ({ get: () => cookie }), headers: async () => ({ get: () => null }) },
    '@/core/utils/auth/jwtAuth': {},
    './posts.query': { findModuleById: async () => board, findPermissionsByModuleId: async () => permissions },
    './permission': load('src/modules/posts/actions/permission.ts'),
  });
  return { api, board, setPermissions: p => { permissions = p; }, setCookie: value => { cookie = { value }; } };
}

test('board policy enforces guest/member/group and independent write/comment permissions', async () => {
  const { api, setPermissions, board } = boardHarness();
  const user = { id: 7, isAdmin: false, groups: [2] };
  setPermissions([{ action: 'read', subjectType: 'group', subjectId: 2 }, { action: 'write', subjectType: 'admin' }, { action: 'comment', subjectType: 'admin' }]);
  assert.equal(await api.canAccessBoard(1, 'read', null), false);
  assert.equal(await api.canAccessBoard(1, 'read', user), true);
  assert.equal(await api.canAccessBoard(1, 'write', user), false);
  assert.equal(await api.canAccessBoard(1, 'comment', user), false);
  board.status = 'inactive'; assert.equal(await api.canAccessBoard(1, 'read', user), false);
});

test('secret and consulting files use the same document policy; password change invalidates secret cookie', async () => {
  const { api, board, setCookie } = boardHarness();
  const doc = { slug: 'private', moduleId: 1, userId: 7, isSecrets: true, published: true, authorPassword: 'hash' };
  assert.equal(await api.canReadDocument(doc, null), false);
  assert.equal(await api.canReadDocument(doc, { id: 7 }), true);
  setCookie(api.secretCookieValue(doc.slug, 'hash'));
  assert.equal(await api.canReadDocument(doc, null), true);
  doc.authorPassword = 'changed'; assert.equal(await api.canReadDocument(doc, null), false);
  doc.isSecrets = false; board.config.consultingState = true;
  assert.equal(await api.canReadDocument(doc, { id: 8 }), false);
  assert.equal(await api.canReadDocument(doc, { id: 7 }), true);
});

test('private uploads cannot be downloaded by guests or other users; packages stay protected', async () => {
  let protectedFile = false, readable = false;
  const api = load('src/modules/attachment/lib/access.ts', {
    '@/core/utils/db/prisma': {
      attachment: { findFirst: async () => ({ userId: 7 }) }, appSetting: { findFirst: async () => null },
      profile: { findFirst: async () => null }, comment: { findMany: async () => [] },
      document: { findMany: async ({ where }) => { assert.equal(where.userId, 7); return [{ slug: 'p', thumbnail: '/storage/uploads/private.png' }]; } },
    },
    '@/modules/posts/actions/access': { canReadDocument: async () => readable },
    '@extensions/serverIntegrations': { isProtectedUpload: async () => protectedFile, isPublicUpload: async () => false },
    './parser': load('src/modules/attachment/lib/parser.ts'),
  });
  const path = '/storage/uploads/private.png';
  assert.equal(await api.canReadUpload(path, null), false);
  assert.equal(await api.canReadUpload(path, { id: 8 }), false);
  assert.equal(await api.canReadUpload(path, { id: 7 }), true);
  readable = true; assert.equal(await api.canReadUpload(path, null), true);
  protectedFile = true; assert.equal(await api.canReadUpload(path, { id: 7, isAdmin: true }), false);
});

test('notification helpers are server-only, not externally callable server actions', () => {
  for (const name of ['notification', 'push', 'web-push']) {
    const text = source(`src/modules/notification/actions/${name}.action.ts`);
    assert.match(text, /import "server-only"/);
    assert.doesNotMatch(text, /["']use server["']/);
  }
});

function documentHarness() {
  const document = { id: 5, slug: 'secret', userId: 7, moduleId: 1, isSecrets: true,
    authorPassword: 'private-hash', title: 'Private title', content: 'Private content',
    extraFieldData: { confidential: 'data' }, module: { config: {} } };
  let allowed = false, viewer = null, writes = 0;
  const query = { findDocument: async () => document, findDocumentBySlug: async () => document,
    insertDocument: async () => writes++, updateDocument: async () => writes++ };
  const api = load('src/modules/document/actions/document.action.ts', {
    '@/core/utils/auth/rateLimit': { consumeRateLimit: async () => ({ allowed: true }) },
    '@/modules/posts/actions/access': { getBoardViewer: async () => viewer,
      canAccessBoard: async () => allowed, canReadDocument: async () => allowed, secretCookieValue: () => 'valid-cookie' },
    'next/headers': { cookies: async () => ({ get: () => undefined }) },
    './document.query': query, '@/modules/document/actions/document.query': query,
    'next/cache': {}, '@/modules/posts/actions/posts.query': { findModuleByMid: async () => ({ id: 1 }) },
    './_type': {}, '@utils/validation/formValidator': {},
    '@utils/trigger/triggerWrapper': { withTrigger: (_name, fn) => fn },
    '@utils/trigger/hookHub': { runGuards: async () => null, applyFilters: async (_event, value) => value }, '@utils/log/logger': { log: { error: () => {} } },
    '@/modules/posts/actions/skinCapability': {}, '@/core/utils/auth/password': {},
  });
  return { api, document, setAllowed: value => { allowed = value; }, setViewer: value => { viewer = value; }, writes: () => writes };
}

test('direct document ID action denies restricted boards and masks locked content and hashes', async () => {
  const h = documentHarness();
  assert.equal((await h.api.getDocument(5)).success, false);
  h.setAllowed(true);
  const result = await h.api.getDocument(5);
  assert.equal(result.success, true); assert.equal(result.data.content, null);
  assert.equal(result.data.authorPassword, undefined);
  assert.deepEqual(result.data.extraFieldData, {});
  assert.notEqual(result.data.title, h.document.title);
  h.setViewer({ id: 7 });
  const owner = await h.api.getDocument(5);
  assert.equal(owner.data.content, h.document.content);
  assert.equal(owner.data.authorPassword, undefined);
});

test('document writes reject a logged-in user without board write permission before validation/DB', async () => {
  const h = documentHarness(); h.setViewer({ id: 7 });
  assert.equal((await h.api.saveDocument('restricted', new FormData())).success, false);
  assert.equal(h.writes(), 0);
});

test('comment action rejects missing comment permission even when document read is allowed', async () => {
  let writes = 0;
  const api = load('src/modules/comment/actions/comment.action.ts', {
    '@/modules/posts/actions/access': { getBoardViewer: async () => ({ id: 7 }),
      canReadDocument: async () => true, canAccessBoard: async (_id, action) => action === 'read' },
    './comment.query': { findDocumentCommentAccessInfo: async () => ({ id: 5, moduleId: 1 }), insertComment: async () => writes++ },
    'next/cache': {}, '@utils/trigger/triggerWrapper': { withTrigger: (_name, fn) => fn },
    '@utils/trigger/hookHub': { runGuards: async () => null, applyFilters: async (_event, value) => value }, '@utils/log/logger': { log: { error: () => {} } },
    '@/core/utils/settings/settings.query': {},
  });
  const form = new FormData(); form.set('documentId', '5'); form.set('content', 'test');
  assert.equal((await api.saveCommentAction(form)).success, false);
  assert.equal(writes, 0);
});

test('notification API ignores forged recipient ID and scopes reads to authenticated user', async () => {
  const api = load('src/app/api/notifications/history/route.ts', {
    'next/server': { NextResponse: { json: data => data } },
    '@/core/utils/auth/authHelper': { getAuthenticatedUser: async () => ({ id: 7 }) },
    '@/modules/notification/actions/notification.action': { findHistoryPage: async id => { assert.equal(id, 7); return []; } },
    '@/modules/notification/actions/settings.action': { getNotificationSettingsRuntimeAction: async () => ({ historyPageSize: 20 }) },
    '../_utils': {},
  });
  assert.deepEqual(await api.GET(new Request('http://localhost/api/notifications/history?userId=999')), []);
});

test('push registration API ignores body userId and requires an authenticated session', async () => {
  let loggedIn = true, target;
  const api = load('src/app/api/mobile/push-tokens/route.ts', {
    'next/server': { NextResponse: { json: (data, init) => ({ data, status: init?.status || 200 }) } },
    '@/core/utils/auth/authHelper': { getAuthenticatedUser: async () => { if (!loggedIn) throw new Error('UNAUTHORIZED'); return { id: 7 }; } },
    '@/modules/notification/actions/push.action': { registerPushTokenAction: async data => { target = data.userId; return { success: true }; } },
  });
  const request = () => new Request('http://localhost/api/mobile/push-tokens', { method: 'POST', body: JSON.stringify({ userId: 999, token: 'x'.repeat(25) }) });
  assert.equal((await api.POST(request())).status, 200); assert.equal(target, 7);
  loggedIn = false; assert.equal((await api.POST(request())).status, 401);
});

test('legacy, expired, tampered and wrong-type JWTs are rejected', async () => {
  const { api } = authHarness();
  const secret = new TextEncoder().encode(process.env.JWT_SECRET);
  const legacy = await new jose.SignJWT({ id: 7, tokenType: 'access' }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(secret);
  assert.equal(await api.verify(legacy), null);
  const access = await api.sign({ id: 7, sid: 's1' }, '1h');
  assert.equal(await api.refreshVerify(access), null);
  const parts = access.split('.');
  parts[1] = Buffer.from(JSON.stringify({ ...jose.decodeJwt(access), isAdmin: true })).toString('base64url');
  assert.equal(await api.verify(parts.join('.')), null);
  const expired = await new jose.SignJWT(jose.decodeJwt(access)).setProtectedHeader({ alg: 'HS256' }).setExpirationTime(1).sign(secret);
  assert.equal(await api.verify(expired), null);
});

const authCookies = () => load('src/core/utils/auth/authCookies.ts', { '@/core/utils/date/timeToSeconds': load('src/core/utils/date/timeToSeconds.ts') });
// proxy가 쓰는 관리자 재확인. required가 true면 본인 확인이 오래된 관리자로 본다.
const reverifyMocks = (required = false) => ({
  '@/core/utils/auth/reverify': { ADMIN_REVERIFY_MESSAGE: 'reverify', adminReverifyRequired: async () => required },
  '@/core/utils/auth/reverifyPolicy': load('src/core/utils/auth/reverifyPolicy.ts'),
});

test('original upload URLs are rewritten before static serving and dotted admin paths still require login', async () => {
  const api = load('src/core/proxy/defaultProxy.ts', {
    'next/server': { NextResponse: { next: () => ({ next: true }), rewrite: url => ({ rewrite: url.pathname }), redirect: url => ({ redirect: url.pathname }), json: () => ({ denied: true }) } },
    '@/core/utils/auth/jwtAuth': { verify: async () => null }, '@/core/utils/redis/redis': {},
    '@/core/utils/auth/authCookies': authCookies(), '@/core/utils/auth/refreshSession': {}, ...reverifyMocks(),
  });
  const request = pathname => ({ method: 'GET', url: `http://localhost${pathname}`,
    nextUrl: { pathname, clone: () => new URL(`http://localhost${pathname}`) }, cookies: { get: () => undefined } });
  assert.deepEqual(await api.proxy(request('/storage/uploads/private.pdf')), { rewrite: '/api/storage/uploads/private.pdf' });
  assert.deepEqual(await api.proxy(request('/admin/file.csv')), { redirect: '/auth/signin' });
});

function proxyHarness(session = null, { reverify = false } = {}) {
  let verified = 0;
  const touched = [];
  const api = load('src/core/proxy/defaultProxy.ts', {
    'next/server': { NextResponse: { next: () => ({ next: true }), rewrite: url => ({ rewrite: url.pathname }),
      redirect: url => ({ redirect: url.pathname }), json: (_body, init) => ({ denied: init.status }) } },
    '@/core/utils/auth/jwtAuth': { verify: async () => { verified++; return session; } },
    '@/core/utils/redis/redis': { expire: async key => { touched.push(key); } },
    '@/core/utils/auth/authCookies': authCookies(), '@/core/utils/auth/refreshSession': {}, ...reverifyMocks(reverify),
  });
  const request = (pathname, { method = 'GET', origin } = {}) => {
    const headers = { host: 'localhost', 'x-forwarded-for': '10.0.0.1', ...(origin ? { origin } : {}) };
    return { method, url: `http://localhost${pathname}`, headers: { get: name => headers[name] ?? null },
      nextUrl: Object.assign(new URL(`http://localhost${pathname}`), { clone: () => new URL(`http://localhost${pathname}`) }),
      cookies: { get: () => (session ? { value: 'token' } : undefined) } };
  };
  return { api, request, touched, verifiedCount: () => verified };
}

const proxyCases = [
  ['/', {}], ['/posts/notice', {}], ['/user', {}], ['/admin', {}], ['/admin/file.csv', {}],
  ['/auth/signin', {}], ['/auth/register', {}], ['/api/auth/me', {}], ['/_next/static/chunk.js', {}],
  ['/storage/uploads/private.pdf', {}], ['/api/posts', { method: 'POST' }],
  ['/api/posts', { method: 'POST', origin: 'http://localhost' }],
  ['/api/posts', { method: 'DELETE', origin: 'https://attacker.example' }],
];

test('proxy without an extension and with a pass-through extension decide every request identically', async () => {
  for (const session of [null, { id: 7, isAdmin: false }, { id: 1, isAdmin: true }]) {
    const { api, request, touched } = proxyHarness(session);
    const passThrough = api.createProxy(async () => undefined);
    const withoutExtension = api.createProxy(null);
    for (const [pathname, init] of proxyCases) {
      const expected = await api.proxy(request(pathname, init));
      assert.deepEqual(await withoutExtension(request(pathname, init)), expected);
      assert.deepEqual(await passThrough(request(pathname, init)), expected);
    }
    if (session) assert.ok(touched.every(key => key === `active_user:${session.id}:10.0.0.1`));
    else assert.equal(touched.length, 0);
  }
  const guest = proxyHarness(null);
  assert.deepEqual(await guest.api.proxy(guest.request('/user')), { redirect: '/auth/signin' });
  assert.deepEqual(await guest.api.proxy(guest.request('/')), { next: true });
  const member = proxyHarness({ id: 7, isAdmin: false });
  assert.deepEqual(await member.api.proxy(member.request('/admin')), { redirect: '/access' });
  assert.deepEqual(await member.api.proxy(member.request('/auth/signin')), { next: true });
  assert.equal(member.verifiedCount(), 1);
});

test('proxy renews an expired access token from the refresh token and gives the new tokens to both sides', async () => {
  const fresh = { userId: 1, accessToken: 'new-access', refreshToken: 'new-refresh', accessTokenMaxAge: 3600, refreshTokenMaxAge: 2592000 };
  const harness = rotation => {
    let rotations = 0;
    const response = body => ({ ...body, cookies: { jar: {}, set(cookie) { this.jar[cookie.name] = [cookie.value, cookie.maxAge, cookie.httpOnly]; } } });
    const api = load('src/core/proxy/defaultProxy.ts', {
      'next/server': { NextResponse: { next: init => response({ next: init?.request?.headers.get('cookie') }), redirect: url => response({ redirect: url.pathname }) } },
      // 갱신으로 받은 새 액세스 토큰만 유효하다. 요청에 실려 온 것은 만료되었다.
      '@/core/utils/auth/jwtAuth': { verify: async token => (token === 'new-access' ? { id: 1, isAdmin: true } : null) },
      '@/core/utils/redis/redis': { expire: async () => {} },
      '@/core/utils/auth/authCookies': authCookies(), ...reverifyMocks(),
      '@/core/utils/auth/refreshSession': { rotateRefreshSession: async token => { rotations++; assert.equal(token, 'old-refresh'); return rotation; } },
    });
    const request = (pathname, jar = { accessToken: 'expired', refreshToken: 'old-refresh', theme: 'dark' }) => {
      const headers = new Headers({ host: 'localhost', cookie: Object.entries(jar).map(([name, value]) => `${name}=${value}`).join('; ') });
      return { method: 'GET', url: `http://localhost${pathname}`, headers, nextUrl: Object.assign(new URL(`http://localhost${pathname}`), { clone: () => new URL(`http://localhost${pathname}`) }),
        cookies: { get: name => (name in jar ? { value: jar[name] } : undefined) } };
    };
    return { api, request, rotations: () => rotations };
  };

  const renewed = harness({ status: 'rotated', ...fresh });
  const admin = await renewed.api.proxy(renewed.request('/admin'));
  assert.equal(admin.next, 'theme=dark; accessToken=new-access; refreshToken=new-refresh');
  assert.deepEqual(admin.cookies.jar, { accessToken: ['new-access', 3600, true], refreshToken: ['new-refresh', 2592000, true] });
  assert.equal(renewed.rotations(), 1);
  // 리프레시 토큰이 없는 방문자와 인증 API(자기 라우트가 갱신한다)는 갱신을 시도하지 않는다.
  assert.equal((await renewed.api.proxy(renewed.request('/admin', {}))).redirect, '/auth/signin');
  assert.deepEqual((await renewed.api.proxy(renewed.request('/api/auth/me'))).cookies.jar, {});
  assert.equal(renewed.rotations(), 1);

  const rejected = harness({ status: 'invalid' });
  const denied = await rejected.api.proxy(rejected.request('/admin'));
  assert.equal(denied.redirect, '/auth/signin');
  assert.deepEqual(denied.cookies.jar, { accessToken: ['', 0, true], refreshToken: ['', 0, true] });

  const busy = harness({ status: 'pending' });
  const waiting = await busy.api.proxy(busy.request('/user'));
  assert.equal(waiting.redirect, '/auth/signin');
  assert.deepEqual(waiting.cookies.jar, {});
});

test('proxy sends an admin with a stale identity check to the reverify screen and refuses other methods', async () => {
  const stale = proxyHarness({ id: 1, isAdmin: true, sid: 'session-1' }, { reverify: true });
  const redirected = [];
  const proxy = stale.api.createProxy(async req => { redirected.push(req.nextUrl.pathname); });
  assert.deepEqual(await proxy(stale.request('/admin/user/list')), { redirect: '/auth/reverify' });
  assert.deepEqual(await proxy(stale.request('/admin/user/list', { method: 'POST', origin: 'http://localhost' })), { denied: 403 });
  // 관리자 화면 밖의 요청과 본인 확인이 유효한 관리자는 그대로 통과한다.
  assert.deepEqual(await proxy(stale.request('/user')), { next: true });
  const fresh = proxyHarness({ id: 1, isAdmin: true, sid: 'session-1' });
  assert.deepEqual(await fresh.api.proxy(fresh.request('/admin/user/list')), { next: true });
  assert.deepEqual(redirected, ['/user']);
});

test('proxy extension response ends the request and receives the core-verified session once', async () => {
  const { api, request, verifiedCount } = proxyHarness({ id: 7, isAdmin: false, sid: 'session-1' });
  const sessions = [];
  const proxy = api.createProxy(async (req, { getSession }) => {
    const session = await getSession();
    sessions.push(await getSession());
    if (!session?.isAdmin && req.nextUrl.pathname.startsWith('/auth/register')) return { blocked: true };
  });
  assert.deepEqual(await proxy(request('/auth/register')), { blocked: true });
  assert.deepEqual(sessions, [{ id: '7', isAdmin: false, sessionId: 'session-1' }]);
  assert.equal(verifiedCount(), 1);
  assert.deepEqual(await proxy(request('/user')), { next: true });
  assert.equal(verifiedCount(), 2);
  assert.deepEqual(await proxy(request('/auth/signin')), { next: true });
});

test('proxy extension cannot override CSRF, upload rewrite or /admin and /user access checks', async () => {
  const calls = [];
  const open = req => { calls.push(req.nextUrl.pathname); return { opened: true }; };
  const guest = proxyHarness(null);
  const guestProxy = guest.api.createProxy(open);
  assert.deepEqual(await guestProxy(guest.request('/api/posts', { method: 'POST' })), { denied: 403 });
  assert.deepEqual(await guestProxy(guest.request('/api/posts', { method: 'PUT', origin: 'https://attacker.example' })), { denied: 403 });
  assert.deepEqual(await guestProxy(guest.request('/api/auth/signin', { method: 'POST', origin: 'https://attacker.example' })), { denied: 403 });
  assert.deepEqual(await guestProxy(guest.request('/storage/uploads/private.pdf')), { rewrite: '/api/storage/uploads/private.pdf' });
  assert.deepEqual(await guestProxy(guest.request('/admin')), { redirect: '/auth/signin' });
  assert.deepEqual(await guestProxy(guest.request('/user')), { redirect: '/auth/signin' });
  const member = proxyHarness({ id: 7, isAdmin: false });
  assert.deepEqual(await member.api.createProxy(open)(member.request('/admin/users')), { redirect: '/access' });
  assert.deepEqual(await guestProxy(guest.request('/_next/static/chunk.js')), { next: true });
  assert.deepEqual(calls, []);
  assert.deepEqual(await guestProxy(guest.request('/api/posts', { method: 'POST', origin: 'http://localhost' })), { opened: true });
  await assert.rejects(guest.api.createProxy(async () => { throw new Error('extension failed'); })(guest.request('/')), /extension failed/);
});

test('proxy entry binds the extension alias, which falls back to an empty core default', () => {
  assert.match(source('src/proxy.ts'), /createProxy\(proxyExtension\)/);
  assert.match(source('src/proxy.ts'), /from "@extensions\/proxy"/);
  assert.deepEqual(JSON.parse(source('tsconfig.json')).compilerOptions.paths['@extensions/proxy'],
    ['./src/extensions/proxy.ts', './src/core/proxy/defaultProxyExtension.ts']);
  assert.equal(load('src/core/proxy/defaultProxyExtension.ts').proxyExtension, null);
});

test('storage endpoint authorizes before touching disk and refuses traversal and symlink escapes', async () => {
  let allowed = false, touched = 0, symlink = false;
  const api = load('src/app/api/storage/uploads/[...path]/route.ts', {
    'next/server': { NextResponse: { json: (data, init) => ({ data, status: init.status }) } },
    path: require('node:path'),
    'fs/promises': {
      realpath: async path => { touched++; return symlink && path.endsWith('private.pdf') ? '/outside/private.pdf' : path; },
      stat: async () => { touched++; return { isFile: () => true }; },
      readFile: async () => { touched++; return Buffer.from('synthetic'); },
    },
    'mime-types': { lookup: () => 'application/pdf' },
    '@/modules/attachment/lib/access': { canReadUpload: async () => allowed },
    '@/modules/posts/actions/access': { getBoardViewer: async () => null },
  });
  const req = { url: 'http://localhost/api/storage/uploads/private.pdf' };
  assert.equal((await api.GET(req)).status, 403); assert.equal(touched, 0);
  allowed = true;
  assert.equal((await api.GET({ url: 'http://localhost/api/storage/uploads/%2e%2e%2foutside.pdf' })).status, 400);
  assert.equal(touched, 0);
  symlink = true; assert.equal((await api.GET(req)).status, 403);
  symlink = false;
  const response = await api.GET(req);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('content-security-policy'), "sandbox; default-src 'none'");
});

test('registration settings and dedicated password-change flow are enforced by the action itself', async () => {
  let viewer = { id: 0, isAdmin: false }, enabled = false, writes = 0;
  const api = load('src/modules/user/actions/user.action.ts', {
    'next/headers': { cookies: async () => ({ get: () => ({ value: 'test-token' }) }) },
    '@/core/utils/auth/jwtAuth': {}, '@/core/utils/auth/reverify': { sensitiveReverifyRejection: async () => null },
    '@/core/utils/auth/safeUser': load('src/core/utils/auth/safeUser.ts'),
    '@utils/auth/password': {},
    './user': { decodeUserToken: async () => viewer, saveUser: async () => { writes++; return { success: true, data: { id: 7 } }; } },
    './_type': {}, './user.query': { findUserById: async () => ({ id: 7, isAdmin: false }) },
    '@utils/validation/formValidator': { validateForm: (_schema, data) => ({ isValid: true, data }) },
    'next/cache': {}, '@utils/redis/redis': {},
    '@/modules/user/actions/auth-settings': { getAuthSettingsRuntimeAction: async () => ({ registrationEnabled: enabled }) },
    '@/modules/notification/actions/notification.action': {},
  });
  const form = new FormData(); form.set('password', 'new-password');
  assert.equal((await api.saveUserAction(form)).success, false); assert.equal(writes, 0);
  enabled = true;
  assert.equal((await api.saveUserAction(form)).success, true); assert.equal(writes, 1);
  viewer = { id: 7, isAdmin: false }; form.set('id', '7');
  assert.equal((await api.saveUserAction(form)).success, false); assert.equal(writes, 1);
  form.delete('password');
  assert.equal((await api.saveUserAction(form)).success, true); assert.equal(writes, 2);
  form.set('id', '-1');
  assert.equal((await api.saveUserAction(form)).success, false);
  form.delete('id'); enabled = false; viewer = { id: 1, isAdmin: true };
  assert.equal((await api.saveUserAction(form)).success, true); assert.equal(writes, 3);
});

test('rate limits use atomic expiring Redis counters and normalize subjects without storing email', async () => {
  const counts = new Map(); let unavailable = false;
  const api = load('src/core/utils/auth/rateLimit.ts', {
    '@/core/utils/redis/redis': { eval: async (script, numKeys, key, seconds) => {
      if (unavailable) throw new Error('Redis unavailable');
      assert.equal(numKeys, 1); assert.match(script, /INCR/); assert.match(script, /EXPIRE/);
      assert.ok(!key.includes('@')); assert.ok(seconds > 0);
      const count = (counts.get(key) || 0) + 1; counts.set(key, count); return [count, seconds];
    } },
  });
  // 한 이메일로는 요청자가 달라도 3번까지다.
  assert.equal(await api.allowRecoveryRequest(' Member@example.com ', '203.0.113.1'), true);
  assert.equal(await api.allowRecoveryRequest('member@example.com', '203.0.113.2'), true);
  assert.equal(await api.allowRecoveryRequest('MEMBER@EXAMPLE.COM', '203.0.113.3'), true);
  assert.equal(await api.allowRecoveryRequest('member@example.com', '203.0.113.4'), false);
  // 요청자 한도는 요청자별로 센다. 한 요청자가 30번을 채워도 다른 요청자는 막히지 않는다.
  for (let index = 0; index < 30; index++) await api.allowRecoveryRequest(`member${index}@example.com`, '198.51.100.1');
  assert.equal(await api.allowRecoveryRequest('fresh@example.com', '198.51.100.1'), false);
  assert.equal(await api.allowRecoveryRequest('fresh@example.com', '198.51.100.2'), true);
  const results = await Promise.all(Array.from({ length: 20 }, () => api.consumeRateLimit('secret', 'same-post', 10, 900)));
  assert.equal(results.filter(r => r.allowed).length, 10);
  counts.clear(); assert.equal(await api.allowRecoveryRequest('member@example.com', '203.0.113.1'), true);
  unavailable = true; await assert.rejects(api.allowRecoveryRequest('member@example.com', '203.0.113.1'), /unavailable/);
});

test('QR throttle runs before session writes and returns Retry-After', async () => {
  let writes = 0;
  const api = load('src/app/api/auth/qr/route.ts', {
    '@/core/utils/auth/rateLimit': { consumeRateLimit: async () => ({ allowed: false, retryAfter: 45 }) },
    qrcode: {}, 'next/server': { NextResponse: { json: (body, options) => ({ body, ...options }) } },
    './_utils': { createRandomToken: () => { writes++; }, writeQrLoginSession: async () => { writes++; } },
  });
  const result = await api.POST({});
  assert.equal(result.status, 429); assert.equal(result.headers['Retry-After'], '45'); assert.equal(writes, 0);
});

test('secret password throttle rejects before expensive password verification', async () => {
  let checks = 0;
  const document = { id: 1, slug: 'private', isSecrets: true, authorPassword: 'hash' };
  const api = load('src/modules/document/actions/document.action.ts', {
    '@/core/utils/auth/rateLimit': { consumeRateLimit: async () => ({ allowed: false }) },
    '@/modules/posts/actions/access': { getBoardViewer: async () => null, canReadDocument: async () => true },
    'next/headers': {}, './document.query': {}, '@/modules/document/actions/document.query': { findDocumentBySlug: async () => document },
    'next/cache': {}, '@/modules/posts/actions/posts.query': {}, './_type': {}, '@utils/validation/formValidator': {},
    '@utils/trigger/triggerWrapper': { withTrigger: (_name, fn) => fn },
    '@utils/trigger/hookHub': { runGuards: async () => null, applyFilters: async (_event, value) => value }, '@utils/log/logger': { log: { error: () => {} } }, '@/modules/posts/actions/skinCapability': {},
    '@/core/utils/auth/password': { verifyPassword: async () => { checks++; return false; } },
  });
  assert.equal((await api.unlockDocumentSecretAction('private', 'guess')).success, false);
  assert.equal(checks, 0);
});

test('login rate-limit identity cannot be changed by spoofing forwarded IP headers', () => {
  const text = source('src/app/api/auth/signin/route.ts');
  const start = text.indexOf('const getLoginRateLimitKeys');
  const end = text.indexOf('const getLoginRateLimitStatus');
  const factory = text.slice(start, end).replace('const getLoginRateLimitKeys', 'export const getLoginRateLimitKeys');
  const compiled = ts.transpileModule(factory, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('exports', 'createHash', compiled)(exports, require('node:crypto').createHash);
  assert.deepEqual(exports.getLoginRateLimitKeys('Member', '198.51.100.1'), exports.getLoginRateLimitKeys('member', '203.0.113.7'));
});
