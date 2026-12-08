import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { LOCK_FILE, buildCoreLock, checkCoreLock, isLockedPath } from './core-lock.mjs';

const script = fileURLToPath(new URL('./core-lock.mjs', import.meta.url));

const CORE_FILES = {
  'package.json': JSON.stringify({ name: 'plextype', version: '0.1.0', scripts: { dev: 'next dev' }, dependencies: { next: '16.0.0' } }, null, 2),
  'README.md': '# Plextype\n',
  'src/core/plextype.json': '{ "version": "1.2.3" }\n',
  'src/core/utils/a.ts': 'export const a = 1;\n',
  'src/modules/user/b.ts': 'export const b = 1;\n',
  'src/app/page.tsx': 'export default function Page() { return null; }\n',
  'scripts/core-lock.mjs': fs.readFileSync(script, 'utf8'),
};

// 배포판을 받은 프로젝트: 코어 파일과 그 잠금 파일이 있고 원본 표시 파일은 없다.
function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'core-lock-'));
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };
  for (const [file, content] of Object.entries(CORE_FILES)) write(file, content);
  write(LOCK_FILE, JSON.stringify(buildCoreLock(root, Object.keys(CORE_FILES))));
  return { root, write };
}

const kinds = (root) => checkCoreLock(root).map((violation) => `${violation.kind} ${violation.path}`);

test('an untouched project passes', () => {
  const { root } = project();
  assert.deepEqual(kinds(root), []);
});

test('modified, deleted and added core files are reported', () => {
  const { root, write } = project();
  write('src/core/utils/a.ts', 'export const a = 2;\n');
  fs.rmSync(path.join(root, 'src/modules/user/b.ts'));
  write('src/modules/user/c.ts', 'export const c = 1;\n');
  assert.deepEqual(kinds(root), ['modified src/core/utils/a.ts', 'deleted src/modules/user/b.ts', 'added src/modules/user/c.ts']);
});

test('project-owned changes are not violations', () => {
  const { root, write } = project();
  // 앱 이름과 버전, 프로젝트의 문서, 확장, 확장이 넘겨받은 라우트, 다시 만드는 Prisma 결과물.
  write('package.json', JSON.stringify({ version: '3.0.0', name: 'my-app', dependencies: { next: '16.0.0' }, scripts: { dev: 'next dev' } }));
  write('README.md', '# My app\n');
  write('src/extensions/hooks.ts', 'export default {};\n');
  write('src/app/page.tsx', '// Extension-owned implementation; edit src/extensions/home/page.tsx.\nexport { default } from "@/extensions/home/page";\n');
  write('src/app/(extensions)/shop/page.tsx', 'export default function Page() { return null; }\n');
  write('src/core/utils/db/generated/client.ts', 'export {};\n');
  write('scripts/my-task.mjs', 'console.log(1);\n');
  assert.deepEqual(kinds(root), []);
});

test('a dependency added to the root package.json is a core change', () => {
  const { root, write } = project();
  write('package.json', JSON.stringify({ name: 'plextype', version: '0.1.0', scripts: { dev: 'next dev' }, dependencies: { next: '16.0.0', lodash: '4.0.0' } }));
  assert.deepEqual(kinds(root), ['modified package.json']);
});

test('a missing or unreadable lock file fails instead of passing', () => {
  const { root, write } = project();
  write(LOCK_FILE, 'not json');
  assert.deepEqual(kinds(root), [`missing-lock ${LOCK_FILE}`]);
  fs.rmSync(path.join(root, LOCK_FILE));
  assert.deepEqual(kinds(root), [`missing-lock ${LOCK_FILE}`]);
});

test('the source repository is never locked', () => {
  const { root, write } = project();
  write('.github/workflows/sync-to-plextype.yml', 'name: Sync\n');
  write('src/core/utils/a.ts', 'export const a = 2;\n');
  assert.equal(checkCoreLock(root), null);
  assert.equal(isLockedPath(root, 'src/core/utils/a.ts'), false);
});

test('isLockedPath covers core files, new files in core folders and the lock itself', () => {
  const { root, write } = project();
  for (const file of ['src/core/utils/a.ts', 'src/core/new.ts', 'src/modules/user/new.ts', 'src/app/page.tsx', 'scripts/core-lock.mjs', LOCK_FILE, path.join(root, 'src/core/utils/a.ts')]) {
    assert.equal(isLockedPath(root, file), true, file);
  }
  for (const file of ['src/extensions/hooks.ts', 'src/app/(extensions)/shop/page.tsx', 'package.json', 'README.md', 'scripts/my-task.mjs', 'src/core/utils/db/generated/client.ts', '../outside.ts']) {
    assert.equal(isLockedPath(root, file), false, file);
  }
  write('src/app/page.tsx', '// Extension-owned implementation; edit the extension.\n');
  assert.equal(isLockedPath(root, 'src/app/page.tsx'), false);
});

const run = (root, args, input) => spawnSync('node', [path.join(root, 'scripts/core-lock.mjs'), ...args], { input, encoding: 'utf8' });

test('the check exits 1 with the list; the hook blocks edits before and reports after', () => {
  const { root, write } = project();
  assert.equal(run(root, []).status, 0);
  const edit = (file) => JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(root, file) } });
  assert.equal(run(root, ['--hook'], edit('src/extensions/hooks.ts')).status, 0);
  const blocked = run(root, ['--hook'], edit('src/core/utils/a.ts'));
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /src\/core\/utils\/a\.ts/);
  const after = JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'sed -i ...' } });
  assert.equal(run(root, ['--hook'], after).status, 0);
  write('src/core/utils/a.ts', 'export const a = 2;\n');
  assert.equal(run(root, ['--hook'], after).status, 2);
  const failed = run(root, []);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /고침  src\/core\/utils\/a\.ts/);
});
