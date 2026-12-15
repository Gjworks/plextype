import { redirect as redirectTo } from "next/navigation";

import { getAuthSettingsRuntimeAction } from "@/modules/user/actions/auth-settings";
import { safeRedirectPath } from "@/modules/user/social/flow";
import PasskeySignin from "@/modules/user/tpl/default/passkeySignin";

export const dynamic = "force-dynamic";

// 패스키로 로그인하는 화면. 로그인 화면의 "패스키로 로그인" 버튼(src/modules/user/passkey/loginProviders.tsx)이 여기로 보낸다.
// 적용된 회원 스킨의 인증 레이아웃(authLayout) 안에 그려진다. 인증 설정에서 패스키를 껐으면 로그인 화면으로 돌려보낸다.
const Page = async ({ searchParams }: { searchParams: Promise<{ redirect?: string | string[] }> }) => {
  const [{ redirect }, settings] = await Promise.all([searchParams, getAuthSettingsRuntimeAction()]);
  const redirectPath = safeRedirectPath(typeof redirect === "string" ? redirect : null);
  const signinHref = redirectPath === "/" ? "/auth/signin" : `/auth/signin?redirect=${encodeURIComponent(redirectPath)}`;
  if (!settings.passkeyEnabled) redirectTo(signinHref);

  return <PasskeySignin redirectPath={redirectPath} signinHref={signinHref} />;
};

export default Page;
