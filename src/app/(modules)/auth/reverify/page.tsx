import { redirect as redirectTo } from "next/navigation";

import { getReverifyOverviewAction } from "@/modules/user/actions/security.action";
import { safeRedirectPath } from "@/modules/user/social/flow";
import Reverify from "@/modules/user/tpl/default/reverify";

export const dynamic = "force-dynamic";

// 이미 로그인한 회원이 패스키나 비밀번호로 본인 확인을 다시 하는 화면(src/core/utils/auth/reverify.ts).
// 본인 확인이 오래된 관리자가 /admin을 열면 proxy가 여기로 보내고, 확인이 끝나면 redirect의 주소로 돌아간다.
// 적용된 회원 스킨의 인증 레이아웃(authLayout) 안에 그려진다. 로그인하지 않았으면 로그인 화면으로 보낸다.
const Page = async ({ searchParams }: { searchParams: Promise<{ redirect?: string | string[] }> }) => {
  const [{ redirect }, overview] = await Promise.all([searchParams, getReverifyOverviewAction()]);
  const redirectPath = safeRedirectPath(typeof redirect === "string" ? redirect : null);
  const signinHref = redirectPath === "/" ? "/auth/signin" : `/auth/signin?redirect=${encodeURIComponent(redirectPath)}`;
  if (!overview.success || !overview.data) redirectTo(signinHref);

  return <Reverify redirectPath={redirectPath} signinHref={signinHref} {...overview.data} />;
};

export default Page;
