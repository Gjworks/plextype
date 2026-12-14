// npm run release의 진입점. 저장소 종류에 맞는 release-it 설정을 고른다.
// - Plextype 원본 저장소: .release-it.plextype.json. 코어 버전(src/core/plextype.json)과 CHANGELOG.md를 올린다.
// - 배포판을 받아 만든 프로젝트: .release-it.json. 앱 버전(package.json)과 CHANGELOG.project.md를 올린다.
// 원본 저장소는 배포판으로 나가지 않는 동기화 워크플로 파일이 있는지로 구분한다.
//
// 프로젝트는 릴리스 전에 받아 둔 Plextype 릴리스 태그를 지운다. 코어 버전 태그는 원본과 Plextype 저장소에만 있어야 한다:
// 프로젝트에 남아 있으면 release-it이 태그를 push할 때 함께 올라가 프로젝트의 버전 목록에 코어 버전이 섞이고,
// 앱 버전이 같은 번호에 도달하면 태그를 만들지 못한다.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const sourceMarker = '.github/workflows/sync-to-plextype.yml';

// upstream 리모트가 없는 프로젝트(쉬운 설치로 코어를 받는 프로젝트)가 Plextype 태그를 대조할 주소.
export const plextypeRepository = 'https://github.com/Gjworks/plextype.git';

export function isPlextypeSource(root) {
  return fs.existsSync(path.join(root, sourceMarker));
}

export function releaseArgs(root, args = []) {
  return isPlextypeSource(root) ? ['--config', '.release-it.plextype.json', ...args] : [...args];
}

// git ls-remote --tags 또는 git show-ref --tags -d 출력에서 태그별 해시 목록을 만든다.
// 주석 태그는 태그 객체와 가리키는 커밋(^{}) 두 줄로 나오므로 둘 다 담는다.
export function parseTagRefs(output) {
  const tags = new Map();
  for (const line of String(output || '').split(/\r?\n/)) {
    const match = /^([0-9a-f]{40,64})\s+refs\/tags\/(.+?)(\^\{\})?$/.exec(line.trim());
    if (!match) continue;
    tags.set(match[2], [...(tags.get(match[2]) || []), match[1]]);
  }
  return tags;
}

// 이름과 해시가 Plextype 저장소의 태그와 같은 태그. 이름만 같고 다른 커밋을 가리키는 태그는 프로젝트가 만든 것이므로 남긴다.
export function plextypeTagNames(localTags, plextypeTags) {
  return [...localTags.keys()].filter((name) => (plextypeTags.get(name) || []).some((sha) => localTags.get(name).includes(sha)));
}

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return { ok: result.status === 0, stdout: result.stdout || '', stderr: result.stderr || '' };
}

// 프로젝트 저장소에서 Plextype 태그를 걷어 낸다. 대조할 수 없으면 태그가 함께 올라가는 것을 막을 수 없으므로 릴리스를 멈춘다.
export function removePlextypeTags(root) {
  const upstream = git(root, ['remote', 'get-url', 'upstream']);
  // 다음 git fetch upstream이 태그를 다시 가져오지 않게 한다.
  if (upstream.ok) git(root, ['config', 'remote.upstream.tagOpt', '--no-tags']);

  const repository = upstream.ok ? upstream.stdout.trim() : plextypeRepository;
  const remote = git(root, ['ls-remote', '--tags', repository]);
  if (!remote.ok) {
    console.error(`Plextype 태그 목록을 가져오지 못해 릴리스를 멈춥니다: ${repository}\n${remote.stderr.trim()}`);
    return false;
  }
  const plextypeTags = parseTagRefs(remote.stdout);

  const names = plextypeTagNames(parseTagRefs(git(root, ['show-ref', '--tags', '-d']).stdout), plextypeTags);
  if (names.length) {
    const removed = git(root, ['tag', '-d', ...names]);
    if (!removed.ok) {
      console.error(`Plextype 태그를 지우지 못해 릴리스를 멈춥니다.\n${removed.stderr.trim()}`);
      return false;
    }
    console.log(`받아 둔 Plextype 릴리스 태그 ${names.length}개를 이 저장소에서 지웠습니다: ${names.join(', ')}`);
  }

  // 이미 origin에 올라간 Plextype 태그는 지우지 않고 알리기만 한다. 원격 태그 삭제는 저장소 관리자가 정할 일이다.
  const origin = git(root, ['ls-remote', '--tags', 'origin']);
  const pushed = origin.ok ? plextypeTagNames(parseTagRefs(origin.stdout), plextypeTags) : [];
  if (pushed.length) {
    console.warn(`origin에 Plextype 릴리스 태그 ${pushed.length}개가 올라가 있습니다. 아래 명령으로 지웁니다.\n  git push origin ${pushed.map((name) => `:refs/tags/${name}`).join(' ')}`);
  }
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const root = process.cwd();
  if (!isPlextypeSource(root) && !removePlextypeTags(root)) process.exit(1);
  const result = spawnSync('npx', ['release-it', ...releaseArgs(root, process.argv.slice(2))], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
