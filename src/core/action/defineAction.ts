import "server-only";
import { randomUUID } from "node:crypto";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { ActionResponse } from "@/core/types/actions";
import { recordAudit, type AuditEntry } from "@/core/utils/audit/audit";
import { consumeRateLimit } from "@/core/utils/auth/rateLimit";
import { log, runWithLogContext } from "@/core/utils/log/logger";
import { can } from "@/core/utils/permission/can";
import { runGuards } from "@/core/utils/trigger/hookHub";
import { dispatchTrigger } from "@/core/utils/trigger/triggerHub";
import {
  ActionError, INTERNAL_ERROR_MESSAGE, authorize, rateLimitSubject, toPlainInput, validateInput,
  type AuthRule, type RateLimitRule, type Viewer,
} from "./pipeline";
import { getClientIp, getViewer } from "./viewer";

export type ActionContext<I> = {
  input: I;
  // auth가 member나 admin이면 반드시 있다. guest면 비로그인일 때 null이다.
  viewer: Viewer | null;
};

export type ActionConfig<S extends z.ZodType | undefined, R> = {
  // "<모듈>.<동작>" 형식(예: "comment.save"). 요청 제한의 키, 오류 기록의 이름, guard와 트리거의 이벤트 이름으로 쓴다.
  name: string;
  // 생략하면 member. 로그인 없이 부를 수 있는 액션만 guest로 연다. { permission: "<key>" }는 그 기능 권한을 받은 회원만 통과시킨다.
  auth?: AuthRule;
  // zod 스키마. FormData는 일반 객체로 바꾼 뒤 검증하므로 숫자·불리언은 z.coerce로 받는다.
  input?: S;
  rateLimit?: RateLimitRule;
  // 성공했을 때 감사 로그(AuditLog)에 남긴다. true면 입력을 metadata로 남기고, 함수면 대상과 설명을 직접 정한다.
  // 관리자 행위와 되돌리기 어려운 변경에 켠다. 조회 액션에는 켜지 않는다.
  audit?: boolean | ((context: ActionContext<S extends z.ZodType ? z.output<S> : unknown> & { result: ActionResponse<R> }) => Omit<AuditEntry, "action" | "actor">);
  handler: (context: ActionContext<S extends z.ZodType ? z.output<S> : unknown>) => Promise<ActionResponse<R>>;
};

/**
 * 서버 액션의 공통 순서(인증 → 요청 제한 → 입력 검증 → guard → 핸들러 → 감사 로그 → 트리거 → 오류 처리)를 고정한다.
 * 액션 이름으로 등록된 guard는 { input, viewer }를 받아 실행을 막을 수 있고, 성공하면 같은 이름의 트리거가 { args: [input], result, viewer }로 실행된다.
 * 핸들러는 업무 로직만 담고 ActionResponse를 돌려준다. 사용자에게 보여줄 실패는 ActionError로 던진다.
 * "use server" 파일에서 `export const saveSomethingAction = defineAction({ ... })`으로 쓴다.
 */
export function defineAction<S extends z.ZodType | undefined = undefined, R = unknown>(config: ActionConfig<S, R>) {
  type Input = S extends z.ZodType ? z.input<S> | FormData : unknown;

  const run = async (rawInput?: Input): Promise<ActionResponse<R>> => {
    try {
      const viewer = await getViewer();
      await authorize(config.auth ?? "member", viewer, can);

      if (config.rateLimit) {
        const subject = rateLimitSubject(config.rateLimit, viewer, await getClientIp());
        // 셀 대상을 알 수 없는 요청을 통과시키면 제한을 우회할 수 있으므로 막는다.
        if (!subject) throw new ActionError("요청을 확인할 수 없습니다.", { status: 400, code: "UNKNOWN_CLIENT" });
        const { allowed } = await consumeRateLimit(`action:${config.name}`, subject, config.rateLimit.limit, config.rateLimit.window);
        if (!allowed) throw new ActionError("요청이 너무 많습니다. 잠시 후 다시 시도해주세요.", { status: 429, code: "RATE_LIMITED" });
      }

      const input = validateInput(config.input, toPlainInput(rawInput));
      const rejection = await runGuards(config.name, { input, viewer });
      if (rejection) return rejection;

      const context = { input, viewer } as ActionContext<any>;
      const result = await runWithLogContext({ userId: viewer?.id }, () => config.handler(context));
      if (result?.success && config.audit) {
        const detail = typeof config.audit === "function"
          ? config.audit({ ...context, result })
          : { metadata: input && typeof input === "object" ? { input } : undefined };
        await recordAudit({ ...detail, action: config.name, actor: viewer ? { id: viewer.id, accountId: viewer.accountId } : null });
      }
      // 트리거는 응답을 기다리게 하지 않는다. 핸들러의 오류는 트리거 허브가 기록한다.
      if (result?.success) void dispatchTrigger(config.name, { args: [input], result, viewer });
      return result;
    } catch (error) {
      // redirect()와 notFound()는 예외로 동작하므로 삼키지 않고 Next.js에 넘긴다.
      unstable_rethrow(error);
      if (error instanceof ActionError) {
        return { success: false, type: "error", message: error.message, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}) };
      }
      log.error("action.failed", { error });
      return { success: false, type: "error", message: INTERNAL_ERROR_MESSAGE };
    }
  };

  // 이 액션이 실행되는 동안의 로그를 요청 ID와 액션 이름으로 묶는다.
  return (rawInput?: Input) => runWithLogContext({ requestId: randomUUID(), action: config.name }, () => run(rawInput));
}

export { ActionError };
export type { AuthRule, RateLimitRule, Viewer };
