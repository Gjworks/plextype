import "server-only";
import { ADMIN_REVERIFY_MESSAGE, currentAdminReverifyRequired } from "@/core/utils/auth/reverify";
import { getLoggedUserAction } from "@/modules/user/actions/user.action";

// 관리자만 통과시킨다. 관리자 재확인을 켠 사이트에서는 본인 확인이 오래된 관리자도 막는다.
export async function requireAdmin() {
  const user = await getLoggedUserAction();
  if (!user.id || !user.isAdmin) throw new Error("관리자 권한이 필요합니다.");
  if (await currentAdminReverifyRequired()) throw new Error(ADMIN_REVERIFY_MESSAGE);
  return user;
}
