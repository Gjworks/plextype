// 기능 권한의 판정 규칙과 선언형 설정의 값 변환·검증을 확인한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function load(file) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)(name => { throw new Error(`Unexpected dependency: ${name}`); }, exports);
  return exports;
}

const { isGranted, mergePermissionDefinitions } = load('src/core/utils/permission/define.ts');
const settings = load('src/core/utils/settings/define.ts');

test('a permission with no grants is admin-only; grants open it to all members or to groups', () => {
  const admin = { id: 1, isAdmin: true, groups: [] };
  const reviewer = { id: 2, isAdmin: false, groups: [5] };
  const member = { id: 3, isAdmin: false, groups: [9] };
  assert.equal(isGranted([], admin), true);
  assert.equal(isGranted([], reviewer), false);
  assert.equal(isGranted([{ subjectType: 'group', subjectId: 5 }], reviewer), true);
  assert.equal(isGranted([{ subjectType: 'group', subjectId: 5 }], member), false);
  assert.equal(isGranted([{ subjectType: 'member' }], member), true);
  assert.equal(isGranted([{ subjectType: 'member' }], null), false);
  // guest 부여는 게시판 권한의 값이다. 기능 권한은 비로그인에게 열리지 않는다.
  assert.equal(isGranted([{ subjectType: 'guest' }], null), false);
  assert.equal(isGranted([{ subjectType: 'group', subjectId: null }], reviewer), false);
});

test('a later declaration of the same permission key replaces the earlier one', () => {
  const merged = mergePermissionDefinitions([[{ key: 'store.review', label: '심사' }, { key: 'store.refund', label: '환불' }], [{ key: 'store.review', label: '상품 심사' }]]);
  assert.deepEqual(merged, [{ key: 'store.review', label: '상품 심사' }, { key: 'store.refund', label: '환불' }]);
});

const definition = settings.defineSettings({
  group: 'store',
  label: 'Store',
  fields: {
    reviewRequired: { type: 'boolean', default: true, label: '심사 후 공개' },
    feeRate: { type: 'number', default: 10, min: 0, max: 100, label: '수수료(%)' },
    supportEmail: { type: 'string', default: '', maxLength: 10, label: '문의 메일' },
    mode: { type: 'select', default: 'manual', options: [{ value: 'manual', label: '수동' }, { value: 'auto', label: '자동' }], label: '정산' },
  },
});

test('stored strings become typed values, and missing or invalid ones fall back to the default', () => {
  assert.deepEqual(settings.parseSettingValues(definition, {}), { reviewRequired: true, feeRate: 10, supportEmail: '', mode: 'manual' });
  assert.deepEqual(
    settings.parseSettingValues(definition, { 'store.reviewRequired': 'false', 'store.feeRate': '12.5', 'store.supportEmail': 'a@b.c', 'store.mode': 'auto' }),
    { reviewRequired: false, feeRate: 12.5, supportEmail: 'a@b.c', mode: 'auto' },
  );
  assert.deepEqual(
    settings.parseSettingValues(definition, { 'store.reviewRequired': 'yes', 'store.feeRate': '', 'store.mode': 'removed-option' }),
    { reviewRequired: true, feeRate: 10, supportEmail: '', mode: 'manual' },
  );
});

test('saving validates every given field, ignores undeclared ones, and leaves absent ones untouched', () => {
  assert.deepEqual(settings.serializeSettingValues(definition, { reviewRequired: false, feeRate: '15', unknown: 'x' }),
    { values: { reviewRequired: 'false', feeRate: '15' }, fieldErrors: {} });
  const invalid = settings.serializeSettingValues(definition, { reviewRequired: 'maybe', feeRate: 101, supportEmail: 'x'.repeat(11), mode: 'weekly' });
  assert.deepEqual(Object.keys(invalid.fieldErrors).sort(), ['feeRate', 'mode', 'reviewRequired', 'supportEmail']);
  assert.equal(settings.serializeSettingValues(definition, { feeRate: '' }).fieldErrors.feeRate, '숫자를 입력해주세요.');
  assert.equal(settings.serializeSettingValues(definition, { feeRate: -1 }).fieldErrors.feeRate, '0 이상이어야 합니다.');
});

test('secret fields keep the stored value when left empty and never fall back to a default', () => {
  const secrets = settings.defineSettings({
    group: 'mailer',
    label: '메일',
    fields: { apiKey: { type: 'secret', label: 'API 키', maxLength: 10 }, sender: { type: 'string', default: '', label: '보내는 주소' } },
  });
  assert.deepEqual(settings.secretFieldNames(secrets), ['apiKey']);
  // 화면은 저장된 값을 받지 못하므로 빈 값은 "바꾸지 않음"이다.
  assert.deepEqual(settings.serializeSettingValues(secrets, { apiKey: '', sender: 'a@b.c' }), { values: { sender: 'a@b.c' }, fieldErrors: {} });
  assert.deepEqual(settings.serializeSettingValues(secrets, { apiKey: 'sk-1' }).values, { apiKey: 'sk-1' });
  assert.equal(settings.serializeSettingValues(secrets, { apiKey: 'x'.repeat(11) }).fieldErrors.apiKey, '10자 이하로 입력해주세요.');
  // 저장된 암호문은 그대로 돌려주고, 푸는 일은 store.ts가 한다.
  assert.deepEqual(settings.parseSettingValues(secrets, { 'mailer.apiKey': 'v1:iv:tag:data' }), { apiKey: 'v1:iv:tag:data', sender: '' });
  assert.deepEqual(settings.parseSettingValues(secrets, {}), { apiKey: '', sender: '' });
});
