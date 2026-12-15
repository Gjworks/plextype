import { redirect } from "next/navigation";

import { getMySecurityAction } from "@/modules/user/actions/security.action";
import { PASSKEY_SECURITY_PATH } from "@/modules/user/passkey/paths";
import SecurityView from "@/modules/user/tpl/default/security";
import { getUserPageFrame } from "@/modules/user/tpl/shared/userPageFrame";

export const dynamic = "force-dynamic";

const TITLE = "로그인·보안";
const DESCRIPTION = "로그인된 기기를 확인하고 패스키를 관리합니다.";

// 로그인한 회원이 자기 계정에 로그인된 기기를 보고 끊거나, 패스키를 등록·삭제하는 화면.
// 적용된 회원 스킨의 마이페이지 틀(pageFrame) 안에 놓고, 틀이 없으면 화면이 제목을 직접 그린다.
const Page = async () => {
  const [result, Frame] = await Promise.all([getMySecurityAction(), getUserPageFrame()]);
  if (!result.success || !result.data) redirect(`/auth/signin?redirect=${PASSKEY_SECURITY_PATH}`);

  const content = <SecurityView title={TITLE} description={DESCRIPTION} framed={Boolean(Frame)} overview={result.data} />;
  return Frame ? <Frame path={PASSKEY_SECURITY_PATH} title={TITLE} description={DESCRIPTION}>{content}</Frame> : content;
};

export default Page;
