// 되돌리기 어려운 관리자 작업을 부르는 화면이 쓰는 브라우저 코드. 클라이언트 컴포넌트에서만 가져온다.
import { REVERIFY_REQUIRED_CODE, reverifyHref } from "@/core/utils/auth/reverifyPolicy";

import { PasskeyClientError, reverifyWithPasskey } from "./browser";

type Coded = { success?: boolean; code?: string } | null | undefined;

const needsCheck = (result: unknown) => (
  (Array.isArray(result) ? result : [result]).some((item: Coded) => item?.success === false && item.code === REVERIFY_REQUIRED_CODE)
);

// 서버 액션을 실행하고, 본인 재확인이 필요하다는 응답(code REVERIFY_REQUIRED)이면 확인을 받은 뒤 한 번 더 실행한다.
// 패스키가 있는 회원은 그 자리에서 브라우저의 패스키 창으로 확인한다. 패스키가 없거나 쓸 수 없으면
// 재확인 화면으로 보내며, 이때 화면에 입력하던 값은 사라지고 확인한 뒤 지금 주소로 돌아온다.
// run은 응답 하나 또는 응답의 배열(여러 건을 한꺼번에 처리할 때)을 돌려준다. 회원이 창을 닫으면 처음의 실패 응답을 그대로 돌려준다.
export async function withIdentityCheck<T>(run: () => Promise<T>): Promise<T> {
  const result = await run();
  if (!needsCheck(result)) return result;
  try {
    await reverifyWithPasskey();
  } catch (error) {
    if (!(error instanceof PasskeyClientError) || error.code !== "cancelled") {
      window.location.assign(reverifyHref(`${window.location.pathname}${window.location.search}`));
    }
    return result;
  }
  return run();
}
