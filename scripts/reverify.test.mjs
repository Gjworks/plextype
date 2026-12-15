// 본인 재확인의 판정(src/core/utils/auth/reverifyPolicy.ts)을 요청·DB 없이 확인한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const policy = {};
new Function('exports', ts.transpileModule(readFileSync(new URL('../src/core/utils/auth/reverifyPolicy.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(policy);

const HOUR = 3600;
const now = Date.UTC(2026, 0, 1, 12);

test('an identity check is stale once the window has passed, and unknown check times count as stale', () => {
  assert.equal(policy.isVerificationStale(now - 11 * HOUR * 1000, 12 * HOUR, now), false);
  assert.equal(policy.isVerificationStale(now - 12 * HOUR * 1000, 12 * HOUR, now), false);
  assert.equal(policy.isVerificationStale(now - 12 * HOUR * 1000 - 1, 12 * HOUR, now), true);
  assert.equal(policy.isVerificationStale(null, 12 * HOUR, now), true);
});

test('the admin window never drops below the window of sensitive actions', () => {
  assert.equal(policy.adminReverifyWindow(12 * HOUR), 12 * HOUR);
  assert.equal(policy.adminReverifyWindow(0), policy.SENSITIVE_REVERIFY_SECONDS);
  assert.equal(policy.adminReverifyWindow(60), policy.SENSITIVE_REVERIFY_SECONDS);
});

test('the reverify address carries only a path on the same site', () => {
  assert.equal(policy.reverifyHref('/admin/user/list?page=2'), '/auth/reverify?redirect=%2Fadmin%2Fuser%2Flist%3Fpage%3D2');
  assert.equal(policy.reverifyHref('https://evil.test/admin'), '/auth/reverify');
  assert.equal(policy.reverifyHref('//evil.test'), '/auth/reverify');
  assert.equal(policy.reverifyHref(null), '/auth/reverify');
});

test('a login counts as an identity check only for an admin without a passkey', () => {
  assert.equal(policy.loginCountsForAdmin(false), true);
  assert.equal(policy.loginCountsForAdmin(true), false);
});
