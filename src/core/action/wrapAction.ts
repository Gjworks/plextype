import "server-only";
import { randomUUID } from "node:crypto";
import { recordAudit, type AuditEntry } from "@/core/utils/audit/audit";
import { runWithLogContext } from "@/core/utils/log/logger";
import { hasGuards, runGuards } from "@/core/utils/trigger/hookHub";
import { dispatchTrigger } from "@/core/utils/trigger/triggerHub";
import { getViewer } from "./viewer";

export type WrapActionOptions<A extends unknown[], R> = {
  // 성공했을 때 감사 로그에 남긴다. true면 액션 이름과 행위자만 남긴다. 인자에는 비밀번호·키가 들어 있을 수 있어 자동으로 남기지 않는다.
  // 대상과 설명을 남기려면 함수를 준다.
  audit?: boolean | ((args: A, result: R) => Omit<AuditEntry, "action" | "actor">);
};

/**
 * 인자와 반환 형태를 바꾸지 않고 기존 서버 액션을 확장 지점으로 만든다.
 * - 실행 전: name으로 등록된 guard가 { args, viewer }를 받아 실행을 막을 수 있다. 막히면 { success: false, type: "error", message }를 돌려준다.
 *   guard는 액션 자신의 권한 확인보다 먼저 실행되므로 viewer가 null이거나 권한 없는 회원일 수 있다.
 * - 성공 후(결과의 success가 true): 감사 로그를 남기고, name으로 등록된 트리거를 { args, result }로 실행한다.
 * - 실행 중의 로그는 요청 ID와 액션 이름으로 묶인다.
 * 인증, 입력 검증, 오류 처리는 감싼 액션이 하던 대로 한다. 새 액션은 이 함수가 아니라 defineAction으로 만든다.
 */
export function wrapAction<F extends (...args: any[]) => Promise<any>>(
  name: string,
  action: F,
  options: WrapActionOptions<Parameters<F>, Awaited<ReturnType<F>>> = {},
): F {
  const wrapped = (...args: Parameters<F>) => runWithLogContext({ requestId: randomUUID(), action: name }, async () => {
    // 로그인 확인은 토큰 검증을 거치므로 guard가 등록된 액션에서만 한다.
    if (hasGuards(name)) {
      const rejection = await runGuards(name, { args, viewer: await getViewer() });
      if (rejection) return rejection;
    }
    const result = await action(...args);
    if (result?.success === true) {
      if (options.audit) await recordAudit({ ...(typeof options.audit === "function" ? options.audit(args, result) : {}), action: name });
      // 트리거는 응답을 기다리게 하지 않는다. 핸들러의 오류는 트리거 허브가 기록한다.
      void dispatchTrigger(name, { args, result });
    }
    return result;
  });
  return wrapped as F;
}
