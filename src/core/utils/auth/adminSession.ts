import { currentAdminReverifyRequired } from "@/core/utils/auth/reverify";
import { getUserSessionAction } from "@/modules/user/actions/user.action";

// 관리자의 회원 정보. 관리자가 아니거나, 관리자 재확인을 켠 사이트에서 본인 확인이 오래되었으면 null이다.
export const getAdminSession = async () => {
  const sessionInfo = await getUserSessionAction();
  if (!sessionInfo?.data?.isAdmin) return null;
  if (await currentAdminReverifyRequired()) return null;
  return sessionInfo.data;
};
