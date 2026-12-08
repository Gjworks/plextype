import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { ActionResponse } from "@/core/types/actions";
import { consumeRateLimit } from "@/core/utils/auth/rateLimit";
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
  // "<모듈>.<동작>" 형식(예: "comment.save"). 요청 제한의 키와 오류 기록의 이름으로 쓴다.
  name: string;
  // 생략하면 member. 로그인 없이 부를 수 있는 액션만 guest로 연다.
  auth?: AuthRule;
  // zod 스키마. FormData는 일반 객체로 바꾼 뒤 검증하므로 숫자·불리언은 z.coerce로 받는다.
  input?: S;
  rateLimit?: RateLimitRule;
  handler: (context: ActionContext<S extends z.ZodType ? z.output<S> : unknown>) => Promise<ActionResponse<R>>;
};

/**
 * 서버 액션의 공통 순서(인증 → 요청 제한 → 입력 검증 → 핸들러 → 오류 처리)를 고정한다.
 * 핸들러는 업무 로직만 담고 ActionResponse를 돌려준다. 사용자에게 보여줄 실패는 ActionError로 던진다.
 * "use server" 파일에서 `export const saveSomethingAction = defineAction({ ... })`으로 쓴다.
 */
export function defineAction<S extends z.ZodType | undefined = undefined, R = unknown>(config: ActionConfig<S, R>) {
  type Input = S extends z.ZodType ? z.input<S> | FormData : unknown;

  return async (rawInput?: Input): Promise<ActionResponse<R>> => {
    try {
      const viewer = await getViewer();
      authorize(config.auth ?? "member", viewer);

      if (config.rateLimit) {
        const subject = rateLimitSubject(config.rateLimit, viewer, await getClientIp());
        // 셀 대상을 알 수 없는 요청을 통과시키면 제한을 우회할 수 있으므로 막는다.
        if (!subject) throw new ActionError("요청을 확인할 수 없습니다.", { status: 400, code: "UNKNOWN_CLIENT" });
        const { allowed } = await consumeRateLimit(`action:${config.name}`, subject, config.rateLimit.limit, config.rateLimit.window);
        if (!allowed) throw new ActionError("요청이 너무 많습니다. 잠시 후 다시 시도해주세요.", { status: 429, code: "RATE_LIMITED" });
      }

      const input = validateInput(config.input, toPlainInput(rawInput));
      return await config.handler({ input, viewer } as ActionContext<any>);
    } catch (error) {
      // redirect()와 notFound()는 예외로 동작하므로 삼키지 않고 Next.js에 넘긴다.
      unstable_rethrow(error);
      if (error instanceof ActionError) {
        return { success: false, type: "error", message: error.message, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}) };
      }
      console.error(`[action:${config.name}]`, error);
      return { success: false, type: "error", message: INTERNAL_ERROR_MESSAGE };
    }
  };
}

export { ActionError };
export type { AuthRule, RateLimitRule, Viewer };
