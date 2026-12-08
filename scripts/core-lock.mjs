// 코어 잠금: 배포판을 받은 프로젝트가 Plextype 코어 파일을 고치지 못하게 한다.
//
// 배포판에는 코어 파일의 SHA-256 목록(src/core/plextype.lock.json)이 들어 있다. 프로젝트의 파일이 그 목록과 다르면
// 개발 서버(predev), 빌드(prebuild), 커밋(.githooks/pre-commit), Claude Code의 편집(.claude/settings.json의 hook)이 멈춘다.
// 코어를 바꾸는 길은 코어 업데이트(git merge upstream/main 또는 npm run plextype -- core)뿐이고, 둘 다 잠금 파일을 함께 바꾼다.
// 프로젝트의 요구는 src/extensions에서 해결한다(README.md의 "코어와 확장").
//
//   node scripts/core-lock.mjs            검사. 어긋난 파일이 있으면 목록을 출력하고 1로 끝난다.
//   node scripts/core-lock.mjs --hook     Claude Code hook. 표준 입력의 hook JSON을 읽고, 막을 때는 2로 끝난다.
//   node scripts/core-lock.mjs --hooks    .githooks를 이 저장소의 git hook 폴더로 등록한다(npm install의 prepare가 부른다).
//   node scripts/core-lock.mjs --write    잠금 파일을 다시 만든다. 배포판을 만드는 워크플로만 실행한다.
//
// 원본 저장소(.github/workflows/sync-to-plextype.yml이 있는 곳)는 코어를 만드는 곳이라 모든 동작이 아무것도 하지 않고 통과한다.
//
// 잠금 파일은 고친 것을 찾아내는 장치이고 서명은 없다. 잠금 파일까지 함께 고친 경우는 Store가 서명한 파일 목록과 견주는
// npm run plextype -- verify가 찾아낸다.
//
// 검사는 서버를 띄울 때마다 돌기 때문에 Node 내장 모듈만 쓴다. --write만 코어 범위 규칙(coreUpdate.ts)을 불러온다.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const LOCK_FILE = 'src/core/plextype.lock.json';
// 원본 저장소에만 있는 파일. scripts/release.mjs의 sourceMarker와 같다.
const SOURCE_MARKER = '.github/workflows/sync-to-plextype.yml';
const VERSION_FILE = 'src/core/plextype.json';
const PACKAGE_JSON = 'package.json';

// 배포판에 들어 있지만 프로젝트가 자기 내용으로 바꾸는 파일. 잠그지 않는다.
const PROJECT_OWNED = new Set(['README.md', '.gitignore']);
// 코어만 파일을 두는 폴더. 여기에 생긴 새 파일도 코어 수정으로 본다. src/app과 scripts는 프로젝트의 파일이 함께 있을 수 있어
// 넣지 않는다(그 안의 코어 파일을 고치거나 지우는 것은 잠금 목록으로 잡힌다).
const CORE_DIRECTORIES = ['src/core', 'src/modules', 'src/layouts', 'src/widgets'];
// 코어 폴더 안에 있지만 프로젝트마다 다시 만드는 결과물(coreUpdate.ts의 EXCLUDED_PATHS와 같은 범위).
const GENERATED = /^src\/core\/utils\/db\/generated\//;
// scripts/sync-extension-routes.mjs와 쉬운 설치가 만드는 연결 파일의 첫 줄. 코어 라우트를 확장이 넘겨받은 자리다.
const ADAPTER_MARKERS = ['// Extension-owned implementation;', '// Implementation is owned by Store;'];

const sha256 = (content) => createHash('sha256').update(content).digest('hex');
const toPosix = (file) => file.split(path.sep).join('/');

// 링크를 거친 경로(macOS의 /var와 /private/var 등)로 온 파일도 루트 기준 경로로 바꾼다. 아직 없는 파일은 있는 상위 폴더까지 푼다.
function real(target) {
  try { return fs.realpathSync(target); }
  catch {
    const parent = path.dirname(target);
    return parent === target ? target : path.join(real(parent), path.basename(target));
  }
}
const relativeToRoot = (root, file) => toPosix(path.relative(real(root), real(path.resolve(root, file))));

export const isCoreSource = (root) => fs.existsSync(path.join(root, SOURCE_MARKER));

// package.json의 name과 version은 프로젝트의 앱 이름과 버전이라 견주지 않는다. 나머지는 키 순서와 무관하게 견준다.
function packageJsonIdentity(content) {
  const sorted = (value) => {
    if (Array.isArray(value)) return value.map(sorted);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]));
    return value;
  };
  try {
    const { name: _name, version: _version, ...rest } = JSON.parse(content.toString('utf8'));
    return sha256(JSON.stringify(sorted(rest)));
  } catch {
    return sha256(content);
  }
}

const identity = (file, content) => (file === PACKAGE_JSON ? packageJsonIdentity(content) : sha256(content));

const isAdapter = (file, content) => file.startsWith('src/app/') && ADAPTER_MARKERS.some((marker) => content.subarray(0, 64).toString('utf8').startsWith(marker));

// files: 프로젝트 루트 기준 경로의 목록. 잠글 수 없는 경로(잠금 파일 자신, 프로젝트의 파일)는 빼고 만든다.
export function buildCoreLock(root, files) {
  const { version } = JSON.parse(fs.readFileSync(path.join(root, VERSION_FILE), 'utf8'));
  const entries = files
    .filter((file) => file !== LOCK_FILE && !PROJECT_OWNED.has(file))
    .sort()
    .map((file) => [file, identity(file, fs.readFileSync(path.join(root, file)))]);
  return { schemaVersion: 1, version, files: Object.fromEntries(entries) };
}

function readLock(root) {
  try {
    const lock = JSON.parse(fs.readFileSync(path.join(root, LOCK_FILE), 'utf8'));
    return lock && lock.schemaVersion === 1 && lock.files && typeof lock.files === 'object' ? lock : null;
  } catch {
    return null;
  }
}

function walk(root, directory, visit) {
  let entries;
  try { entries = fs.readdirSync(path.join(root, directory), { withFileTypes: true }); }
  catch { return; }
  for (const entry of entries) {
    // .DS_Store 같은 운영체제 파일과 편집기의 임시 파일.
    if (entry.name.startsWith('.')) continue;
    const file = `${directory}/${entry.name}`;
    if (entry.isDirectory()) walk(root, file, visit);
    else visit(file);
  }
}

// 잠금과 어긋난 파일의 목록. 원본 저장소이면 null.
// kind: "missing-lock"(잠금 파일이 없거나 읽을 수 없음) | "modified" | "deleted" | "added"
export function checkCoreLock(root) {
  if (isCoreSource(root)) return null;
  const lock = readLock(root);
  if (!lock) return [{ kind: 'missing-lock', path: LOCK_FILE }];
  const violations = [];
  for (const [file, expected] of Object.entries(lock.files)) {
    let content;
    try { content = fs.readFileSync(path.join(root, file)); }
    catch { violations.push({ kind: 'deleted', path: file }); continue; }
    if (isAdapter(file, content)) continue;
    if (identity(file, content) !== expected) violations.push({ kind: 'modified', path: file });
  }
  for (const directory of CORE_DIRECTORIES) {
    walk(root, directory, (file) => {
      if (file !== LOCK_FILE && !GENERATED.test(file) && !(file in lock.files)) violations.push({ kind: 'added', path: file });
    });
  }
  return violations.sort((left, right) => left.path.localeCompare(right.path));
}

// 이 경로에 쓰는 것이 코어 수정인지. 편집 전에 막는 hook이 쓴다.
export function isLockedPath(root, file) {
  if (isCoreSource(root)) return false;
  const relative = relativeToRoot(root, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return false;
  if (relative === LOCK_FILE) return true;
  // name과 version은 프로젝트의 값이다. 나머지를 고쳤는지는 편집 뒤의 검사가 본다.
  if (relative === PACKAGE_JSON || PROJECT_OWNED.has(relative)) return false;
  const lock = readLock(root);
  if (lock && relative in lock.files) {
    try { return !isAdapter(relative, fs.readFileSync(path.join(root, relative))); }
    catch { return true; }
  }
  return CORE_DIRECTORIES.some((directory) => relative.startsWith(`${directory}/`)) && !GENERATED.test(relative);
}

const LABELS = { modified: '고침', deleted: '지움', added: '추가' };

export function describeViolations(violations) {
  if (violations.some((violation) => violation.kind === 'missing-lock')) {
    return [
      `Plextype 코어 잠금 파일(${LOCK_FILE})이 없거나 읽을 수 없습니다.`,
      '코어 업데이트로 되돌립니다: git checkout upstream/main -- src/core/plextype.lock.json 또는 npm run plextype -- core',
    ].join('\n');
  }
  const shown = violations.slice(0, 40).map((violation) => `  ${LABELS[violation.kind]}  ${violation.path}`);
  if (violations.length > shown.length) shown.push(`  ... 외 ${violations.length - shown.length}개`);
  return [
    `Plextype 코어 파일 ${violations.length}개가 배포판과 다릅니다. 코어는 프로젝트에서 고치지 않습니다.`,
    ...shown,
    '',
    '되돌리는 방법',
    '  - 고치거나 지운 파일: git checkout <받은 코어의 커밋 또는 upstream/main> -- <파일>',
    '  - 추가한 파일: src/extensions로 옮깁니다.',
    '요구 사항은 src/extensions의 확장(hooks.ts, triggerRegistry.ts, registry.tsx, permissions.ts, settings.ts, jobs.ts)으로 해결합니다.',
    '필요한 확장 지점이 코어에 없으면 Plextype 원본 저장소에 요청합니다.',
  ].join('\n');
}

// Claude Code hook. 편집 도구는 실행 전에 경로로 막고, 그 밖의 도구(Bash 등)는 실행 뒤에 전체를 검사해 되돌리게 한다.
// 2로 끝나면 표준 오류의 내용이 모델에게 전달된다.
function runHook(root) {
  let input = {};
  try { input = JSON.parse(fs.readFileSync(0, 'utf8')); }
  catch { /* 입력이 없으면 전체 검사만 한다. */ }
  if (input.hook_event_name === 'PreToolUse') {
    const target = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
    if (typeof target === 'string' && isLockedPath(root, target)) {
      console.error([
        `${relativeToRoot(root, target)}은(는) Plextype 코어 파일이라 이 프로젝트에서 고칠 수 없습니다.`,
        '같은 요구를 src/extensions의 확장으로 구현하세요(AGENTS.md의 "Plextype 코어 보호"). 확장 지점이 없으면 작업을 멈추고 사용자에게 알리세요.',
      ].join('\n'));
      return 2;
    }
    return 0;
  }
  const violations = checkCoreLock(root);
  if (!violations || violations.length === 0) return 0;
  console.error(`${describeViolations(violations)}\n\n방금 한 변경을 되돌린 뒤 계속하세요. 잠금 파일과 이 검사를 고치거나 끄지 마세요.`);
  return 2;
}

// .githooks를 git hook 폴더로 등록한다. 이미 다른 폴더를 쓰는 저장소와 git이 없는 환경(컨테이너 빌드)은 건드리지 않는다.
function installGitHooks(root) {
  if (isCoreSource(root) || !fs.existsSync(path.join(root, '.git')) || !fs.existsSync(path.join(root, '.githooks/pre-commit'))) return;
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    let current = '';
    try { current = git('config', '--local', '--get', 'core.hooksPath'); }
    catch { /* 설정이 없으면 git이 1로 끝난다. */ }
    if (current && current !== '.githooks') return;
    // ZIP으로 받은 코어(쉬운 설치)는 실행 권한이 빠져 있다.
    fs.chmodSync(path.join(root, '.githooks/pre-commit'), 0o755);
    if (!current) git('config', '--local', 'core.hooksPath', '.githooks');
  } catch { /* hook 등록에 실패해도 설치는 계속한다. 검사는 predev와 prebuild에서도 돈다. */ }
}

async function writeLock(root) {
  const { isCoreReleasePath } = await import('../src/modules/installer/lib/coreUpdate.ts');
  // 추적 중인 파일과, 배포 준비 단계가 방금 만들어 아직 커밋하지 않은 파일. .gitignore에 걸리는 파일은 뺀다.
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0').filter((file) => file && isCoreReleasePath(file) && fs.existsSync(path.join(root, file)));
  const lock = buildCoreLock(root, files);
  fs.writeFileSync(path.join(root, LOCK_FILE), `${JSON.stringify(lock, null, 2)}\n`);
  return Object.keys(lock.files).length;
}

// 링크를 거친 경로로 불려도 실행되어야 한다. 경로가 달라 보인다고 건너뛰면 검사가 조용히 통과한다.
const invoked = () => {
  try { return pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url; }
  catch { return false; }
};

if (process.argv[1] && invoked()) {
  // hook은 어느 폴더에서든 불릴 수 있어 이 파일의 위치로 프로젝트 루트를 정한다.
  const root = path.resolve(path.dirname(fs.realpathSync(process.argv[1])), '..');
  const mode = process.argv[2];
  if (mode === '--hook') process.exit(runHook(root));
  else if (mode === '--hooks') installGitHooks(root);
  else if (mode === '--write') console.log(`Locked ${await writeLock(root)} core files in ${LOCK_FILE}.`);
  else {
    const violations = checkCoreLock(root);
    if (violations && violations.length) {
      console.error(describeViolations(violations));
      process.exit(1);
    }
  }
}
