// guard와 filter의 실행 순서, 차단, 오류 처리를 확인한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/utils/trigger/hooks.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const hooks = {};
new Function('require', 'exports', compiled)(name => { throw new Error(`Unexpected dependency: ${name}`); }, hooks);
const { applyFiltersWith, defineHooks, reject, runGuardsWith, GUARD_FAILED_MESSAGE } = hooks;

const quiet = async fn => {
  const original = console.error; console.error = () => {};
  try { return await fn(); } finally { console.error = original; }
};

test('guards run in registration order and the first rejection stops the rest', async () => {
  const ran = [];
  const packageHooks = defineHooks({ guards: { 'comment.saving': [
    async ({ input }) => { ran.push('package'); if (input.content.includes('광고')) return reject('금칙어가 포함되어 있습니다.', { content: '금칙어' }); },
  ] } });
  const projectHooks = defineHooks({ guards: { 'comment.saving': [() => { ran.push('project'); }] } });
  const sources = [packageHooks, projectHooks];

  assert.equal(await runGuardsWith(sources, 'comment.saving', { input: { content: '안녕하세요' } }), null);
  assert.deepEqual(ran, ['package', 'project']);

  ran.length = 0;
  assert.deepEqual(await runGuardsWith(sources, 'comment.saving', { input: { content: '광고입니다' } }),
    { success: false, type: 'error', message: '금칙어가 포함되어 있습니다.', fieldErrors: { content: '금칙어' } });
  assert.deepEqual(ran, ['package']);
  assert.equal(await runGuardsWith(sources, 'document.saving', {}), null);
});

test('a guard that throws blocks the action instead of letting it through', async () => {
  const sources = [defineHooks({ guards: { 'user.saving': [() => { throw new Error('spam service down'); }] } })];
  const result = await quiet(() => runGuardsWith(sources, 'user.saving', {}));
  assert.deepEqual(result, { success: false, type: 'error', message: GUARD_FAILED_MESSAGE });
});

test('filters pass the value along; one that returns nothing or throws leaves it unchanged', async () => {
  const sources = [
    defineHooks({ filters: { 'comment.content': [value => value.trim(), () => {}, () => { throw new Error('broken'); }] } }),
    defineHooks({ filters: { 'comment.content': [(value, context) => `${value} (${context.documentId})`] } }),
  ];
  assert.equal(await quiet(() => applyFiltersWith(sources, 'comment.content', '  hi  ', { documentId: 3 })), 'hi (3)');
  assert.equal(await applyFiltersWith(sources, 'document.content', 'same', {}), 'same');
  assert.equal(await applyFiltersWith([defineHooks({ filters: { 'x.value': [() => ''] } })], 'x.value', 'a', {}), '');
});
