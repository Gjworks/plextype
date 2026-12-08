// 로그의 민감 필드 가림과 요청 맥락 전파를 확인한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../src/core/utils/log/logger.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const logger = {};
new Function('require', 'exports', compiled)(require, logger);
const { getLogContext, log, redact, runWithLogContext } = logger;

const capture = fn => {
  const lines = [];
  const original = { ...console };
  for (const level of ['info', 'warn', 'error']) console[level] = (...args) => lines.push([level, ...args]);
  try { fn(); } finally { Object.assign(console, original); }
  return lines;
};

test('fields that hold credentials are redacted at any depth, and errors keep their message', () => {
  const circular = { name: 'loop' }; circular.self = circular;
  const result = redact({
    accountId: 'member', password: 'p', user: { refreshToken: 't', nickName: 'n' },
    headers: [{ Authorization: 'Bearer x' }], error: new Error('boom'), at: new Date(0), circular,
  });
  assert.equal(result.accountId, 'member');
  assert.equal(result.password, '[REDACTED]');
  assert.deepEqual(result.user, { refreshToken: '[REDACTED]', nickName: 'n' });
  assert.deepEqual(result.headers, [{ Authorization: '[REDACTED]' }]);
  assert.equal(result.error.message, 'boom');
  assert.equal(result.at, '1970-01-01T00:00:00.000Z');
  assert.ok(JSON.stringify(result).includes('[TRUNCATED]'));
});

test('logs inside a context carry its request ID and action, across awaits and nesting', async () => {
  assert.deepEqual(getLogContext(), {});
  await runWithLogContext({ requestId: 'r1', action: 'comment.save' }, async () => {
    await Promise.resolve();
    runWithLogContext({ userId: 7 }, () => assert.deepEqual(getLogContext(), { requestId: 'r1', action: 'comment.save', userId: 7 }));
    assert.deepEqual(getLogContext(), { requestId: 'r1', action: 'comment.save' });
  });
});

test('production output is one JSON line per entry', () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const lines = capture(() => runWithLogContext({ requestId: 'r1' }, () => log.error('action.failed', { token: 'x', error: new Error('boom') })));
    assert.equal(lines.length, 1);
    assert.equal(lines[0][0], 'error');
    const entry = JSON.parse(lines[0][1]);
    assert.equal(entry.event, 'action.failed');
    assert.equal(entry.level, 'error');
    assert.equal(entry.requestId, 'r1');
    assert.equal(entry.token, '[REDACTED]');
    assert.equal(entry.error.message, 'boom');
    assert.ok(!lines[0][1].includes('\n'));
  } finally { process.env.NODE_ENV = previous; }
});
