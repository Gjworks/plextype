// 확장이 선언하는 기능 권한의 형식과 판정 규칙. 게시판의 목록·읽기·쓰기 권한(src/modules/posts/actions/permission.ts)과는 별개다.
// 요청·DB에 닿지 않는다. 부여 내용을 읽어 판정하는 쪽은 can.ts다.

export type PermissionDefinition = {
  // "<모듈>.<동작>" 형식(예: "store.review"). 한 번 정한 뒤에는 바꾸지 않는다. 부여 내용이 이 값으로 저장된다.
  key: string;
  // 관리자의 기능 권한 화면에 보이는 이름과 설명.
  label: string;
  description?: string;
};

// 패키지는 루트의 permissions.ts에서, 프로젝트는 src/extensions/permissions.ts에서 이 결과를 export default로 내보낸다.
export const definePermissions = (definitions: PermissionDefinition[]) => definitions;

// 권한을 받은 대상. member는 로그인한 모든 회원, group은 subjectId의 회원 그룹이다.
export type PermissionGrant = { subjectType: string; subjectId?: number | null };

export type PermissionViewer = { id: number; isAdmin?: boolean | null; groups?: number[] } | null;

// 관리자는 항상 통과한다. 그 밖에는 부여된 대상에 들어야 통과하며, 부여가 하나도 없으면 관리자만 쓸 수 있다.
// 게시판 권한과 달리 비어 있을 때 닫혀 있다. 새로 설치한 기능이 설정 전에 모두에게 열리지 않게 하기 위함이다.
export function isGranted(grants: PermissionGrant[], viewer: PermissionViewer) {
  if (!viewer?.id) return false;
  if (viewer.isAdmin) return true;
  const groups = (viewer.groups ?? []).map(Number);
  return grants.some((grant) => (
    grant.subjectType === "member" || (grant.subjectType === "group" && grant.subjectId != null && groups.includes(Number(grant.subjectId)))
  ));
}

// 같은 key를 여러 곳이 선언하면 나중 것(프로젝트 확장)의 이름과 설명을 쓴다.
export function mergePermissionDefinitions(sources: PermissionDefinition[][]) {
  const merged = new Map<string, PermissionDefinition>();
  for (const source of sources) for (const definition of source) merged.set(definition.key, definition);
  return [...merged.values()];
}
