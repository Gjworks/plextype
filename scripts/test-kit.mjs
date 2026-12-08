// 확장과 패키지의 guard·filter·트리거·작업을 서버와 DB 없이 테스트하는 도구.
//
// 테스트는 node --test로 실행하는 *.test.mjs 파일로 쓴다. TypeScript 파일은 loadTs로 불러오고, 그 파일이 가져오는 모듈은
// mocks로 바꿔 넣는다. 바꿔 넣지 않은 모듈을 가져오면 테스트가 실패하므로, 테스트가 DB나 외부 서비스에 닿지 않는다.
//
//   import { loadTs, runGuards, applyFilters, fireTrigger, runJob } from '../../../scripts/test-kit.mjs';
//
//   const hooks = loadTs('src/extensions/shop/hooks.ts', { '@/extensions/shop/actions/shop.query': { countOrders: async () => 3 } }).default;
//   assert.equal((await runGuards(hooks, 'comment.saving', { input: { content: '광고' } }))?.message, '사용할 수 없는 단어가 있습니다.');
//
// 실행: node --test "src/extensions/**/*.test.mjs"
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));
const nodeRequire = createRequire(import.meta.url);

// 등록 형식을 만드는 코어 파일. 요청과 DB에 닿지 않아 그대로 실행한다.
const PURE_CORE_MODULES = {
  '@/core/utils/trigger/hooks': 'src/core/utils/trigger/hooks.ts',
  '@/core/utils/trigger/define': 'src/core/utils/trigger/define.ts',
  '@/core/utils/job/define': 'src/core/utils/job/define.ts',
  '@/core/utils/permission/define': 'src/core/utils/permission/define.ts',
  '@/core/utils/settings/define': 'src/core/utils/settings/define.ts',
};

// 테스트 중에 남은 로그. loadTs로 불러온 파일이 log를 부르면 여기에 [level, event, fields]로 쌓인다.
export const logs = [];
const log = Object.fromEntries(['debug', 'info', 'warn', 'error'].map((level) => [level, (event, fields) => { logs.push([level, event, fields]); }]));
const BUILT_IN_MOCKS = { 'server-only': {}, '@/core/utils/log/logger': { log, runWithLogContext: (_context, fn) => fn() } };

/**
 * 프로젝트 루트 기준 경로의 TypeScript 파일 하나를 실행해 그 파일이 내보낸 것을 돌려준다.
 * mocks: 모듈 이름(파일에 적힌 그대로) → 대신 넣을 값. 타입만 가져오는 import는 지워지므로 넣지 않아도 된다.
 * 같은 폴더의 다른 파일("./helper")도 mocks에 넣어야 한다. 그대로 실행하려면 loadTs로 먼저 불러 그 결과를 넣는다.
 */
export function loadTs(file, mocks = {}) {
  const source = readFileSync(path.join(root, file), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled)((name) => {
    if (name in mocks) return mocks[name];
    if (name in BUILT_IN_MOCKS) return BUILT_IN_MOCKS[name];
    if (name in PURE_CORE_MODULES) return loadTs(PURE_CORE_MODULES[name]);
    if (name.startsWith('node:') || name === 'zod') return nodeRequire(name);
    throw new Error(`${file} imports "${name}", which the test did not provide. Pass it in mocks.`);
  }, module, module.exports);
  return module.exports;
}

const hooks = loadTs('src/core/utils/trigger/hooks.ts');

// defineHooks의 결과(여럿이면 배열, 등록 순서대로)에 대해 guard를 실행한다. 막히면 실패 응답을, 통과하면 null을 돌려준다.
export const runGuards = (registrations, event, payload) => hooks.runGuardsWith([registrations].flat(), event, payload);

// defineHooks의 결과에 대해 filter를 차례로 적용한 값을 돌려준다.
export const applyFilters = (registrations, event, value, context) => hooks.applyFiltersWith([registrations].flat(), event, value, context);

// defineTriggers의 결과에서 이 이벤트의 핸들러를 모두 실행한다. map은 적용하지 않으며 핸들러는 (data = {}, context)를 받는다.
// 실제 허브와 달리 핸들러의 예외를 삼키지 않는다.
export async function fireTrigger(triggers, event, context = {}) {
  for (const registration of triggers[event] ?? []) await registration.handler({}, context);
}

// defineJob의 결과를 한 번 실행한다. 실패하면 예외가 그대로 나온다.
export const runJob = (job, payload, context = {}) => job.handler(payload, { jobId: 'test-job', attempt: 1, ...context });
