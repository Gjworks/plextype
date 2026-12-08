import "server-only";
import extensionPermissions from "@extensions/permissions";
import { installedPermissions } from "@/packages/installedPermissions";
import { isGranted, mergePermissionDefinitions, type PermissionViewer } from "./define";
import { findGrantsByKeyQuery } from "./permission.query";

// 쉬운 설치 패키지, 프로젝트 확장 순서로 합친 기능 권한 목록. 관리자의 기능 권한 화면이 이 목록을 보여준다.
export const getPermissionDefinitions = () => mergePermissionDefinitions([...installedPermissions, extensionPermissions]);

// viewer가 key 권한을 가졌는지. 관리자는 조회 없이 통과한다.
export async function can(viewer: PermissionViewer, key: string) {
  if (!viewer?.id) return false;
  if (viewer.isAdmin) return true;
  return isGranted(await findGrantsByKeyQuery(key), viewer);
}
