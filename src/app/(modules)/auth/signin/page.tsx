import type React from "react";

import { getPublicSiteSettingsAction } from "@/modules/admin/actions/settings.action";
import Signin from "@/modules/user/tpl/default/signin";
import { LoginProviderButtonList } from "@/modules/user/tpl/shared/LoginProviderButtons";
import { getLoginProviders } from "@/core/utils/auth/loginProviders";
import { getAuthSettingsRuntimeAction } from "@/modules/user/actions/auth-settings";
import { userLayouts } from "@extensions";

const Page = async ({ searchParams }: { searchParams: Promise<{ redirect?: string | string[] }> }) => {
  const { redirect } = await searchParams;
  const [settings, loginProviderList, authSettings] = await Promise.all([
    getPublicSiteSettingsAction(),
    getLoginProviders(typeof redirect === "string" ? redirect : undefined),
    getAuthSettingsRuntimeAction(),
  ]);
  // 스킨은 이 값이 true일 때 폼 안에 RememberLoginField(@/modules/user/tpl/shared/RememberLoginField)를 놓는다.
  const rememberLogin = authSettings.rememberLoginEnabled;
  const userLayoutKey = settings.data?.userLayout || "default";
  const skin = userLayouts[userLayoutKey];
  const SelectedSignin: React.ComponentType<any> = skin?.signin || Signin;
  const loginProviders = <LoginProviderButtonList providers={loginProviderList} />;

  // 코어의 기본 화면과, 직접 놓겠다고 밝힌 스킨에는 버튼을 넘겨 원하는 자리에 놓게 한다.
  // 버튼을 자기 모양으로 그리려는 스킨은 loginProviders 대신 loginProviderList(수단 목록)를 쓴다.
  // 그 밖의 스킨은 버튼을 받는 줄 모를 수 있으므로 코어가 화면 아래에 놓는다. 스킨을 바꿔도 로그인 수단이 사라지지 않는다.
  if (!skin?.signin || skin.placesLoginProviders) return <SelectedSignin loginProviders={loginProviders} loginProviderList={loginProviderList} rememberLogin={rememberLogin} />;
  return (
    <>
      <SelectedSignin rememberLogin={rememberLogin} />
      {loginProviders}
    </>
  );
};

export default Page;
