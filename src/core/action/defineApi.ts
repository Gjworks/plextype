import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import { consumeRateLimit } from "@/core/utils/auth/rateLimit";
import { assertAdminVerified, assertIdentityConfirmed } from "@/core/utils/auth/reverify";
import { verify } from "@/core/utils/auth/jwtAuth";
import { log, runWithLogContext } from "@/core/utils/log/logger";
import { can } from "@/core/utils/permission/can";
import { readBearerToken, verifyApiToken } from "@/modules/user/actions/apiToken.query";
import {
  ActionError, INTERNAL_ERROR_MESSAGE, authorize, clientIpFrom, rateLimitSubject, toPlainInput, validateInput,
  type AuthRule, type ConfirmIdentityRule, type RateLimitRule, type Viewer,
} from "./pipeline";

// API 토큰으로 부른 요청의 주인. auth가 { token }일 때만 있다.
export type ApiTokenOwner = { userId: number; tokenName: string; accountName: string };

export type ApiContext<I, P> = {
  request: NextRequest;
  input: I;
  // 라우트의 동적 구간(예: [uuid]).
  params: P;
  viewer: Viewer | null;
  token: ApiTokenOwner | null;
};

export type ApiConfig<S extends z.ZodType | undefined, R, P> = {
  // "<모듈>.<동작>" 형식. 요청 제한의 키와 오류 기록의 이름으로 쓴다.
  name: string;
  // 생략하면 member. { permission: "<key>" }는 그 기능 권한을 받은 회원만, { token: "<scope>" }는 회원이 발급한 API 토큰 중 그 scope를 가진 것만 받는다.
  auth?: AuthRule | { token: string };
  // GET·HEAD·DELETE는 쿼리 문자열을, 그 밖의 메서드는 본문(JSON 또는 폼)을 검증한다.
  input?: S;
  rateLimit?: RateLimitRule;
  // 실행 전에 본인 재확인을 요구한다(defineAction의 confirmIdentity와 같다). 오래되었으면 403 REVERIFY_REQUIRED다.
  // 회원의 로그인 세션에 남는 확인이라, API 토큰으로 부르는 API({ token })에는 쓸 수 없고 그 요청은 401로 거절한다.
  confirmIdentity?: ConfirmIdentityRule;
  // 돌려준 값은 data에 담긴다. 상태 코드나 헤더를 직접 정하려면 Response를 돌려준다.
  handler: (context: ApiContext<S extends z.ZodType ? z.output<S> : unknown, P>) => Promise<R | Response>;
};

const errorResponse = (error: ActionError, headers?: HeadersInit) => NextResponse.json({
  success: false, type: "error", code: error.code, message: error.message, data: null,
  ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
}, { status: error.status, headers });

async function readInput(request: NextRequest) {
  if (["GET", "HEAD", "DELETE"].includes(request.method)) {
    return toPlainInput(searchParamsToFormData(request.nextUrl.searchParams));
  }
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data") || contentType.includes("application/x-www-form-urlencoded")) {
    return toPlainInput(await request.formData());
  }
  const text = await request.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ActionError("본문이 올바른 JSON이 아닙니다.", { status: 400, code: "INVALID_JSON" });
  }
}

// 쿼리 문자열도 같은 이름이 여러 번 올 수 있으므로 본문과 같은 규칙으로 객체를 만든다.
function searchParamsToFormData(params: URLSearchParams) {
  const form = new FormData();
  params.forEach((value, key) => form.append(key, value));
  return form;
}

async function viewerFrom(request: NextRequest): Promise<Viewer | null> {
  const token = readBearerToken(request.headers.get("authorization")) || request.cookies.get("accessToken")?.value;
  const verified = token ? await verify(token) : null;
  if (!verified?.id) return null;
  return { id: verified.id, accountId: verified.accountId, isAdmin: Boolean(verified.isAdmin), groups: verified.groups ?? [], nickName: verified.nickName, sessionId: verified.sid };
}

/**
 * route.ts의 메서드 핸들러를 만든다. 인증 → 본인 재확인 → 요청 제한 → 입력 검증 → 핸들러 순서와 응답 형식을 고정한다.
 * 성공은 { success: true, type: "success", message: "", data }, 실패는 { success: false, type: "error", code, message, data: null }이다.
 * `export const GET = defineApi({ ... })`으로 쓴다.
 */
export function defineApi<S extends z.ZodType | undefined = undefined, R = unknown, P = Record<string, string>>(config: ApiConfig<S, R, P>) {
  const run = async (request: NextRequest, route?: { params?: Promise<P> }): Promise<Response> => {
    try {
      const auth = config.auth ?? "member";
      let viewer: Viewer | null = null;
      let token: ApiTokenOwner | null = null;

      if (typeof auth === "object" && "token" in auth) {
        const bearer = readBearerToken(request.headers.get("authorization"));
        token = bearer ? await verifyApiToken(bearer, auth.token) : null;
        if (!token) throw new ActionError("API 토큰이 없거나 권한이 부족합니다.", { status: 401, code: "UNAUTHORIZED" });
      } else {
        viewer = await viewerFrom(request);
        await authorize(auth, viewer, can);
        // 관리자 재확인을 켠 사이트는 본인 확인이 오래된 관리자의 요청을 REVERIFY_REQUIRED로 거절한다.
        if (auth === "admin") await assertAdminVerified(viewer!);
      }
      if (config.confirmIdentity) {
        if (!viewer?.id) throw new ActionError("로그인이 필요합니다.", { status: 401, code: "UNAUTHORIZED" });
        await assertIdentityConfirmed(viewer, config.confirmIdentity);
      }

      if (config.rateLimit) {
        const clientIp = clientIpFrom(request.headers.get("x-forwarded-for"), request.headers.get("x-real-ip"));
        // API 토큰 요청은 토큰 주인을 회원으로 보고 센다.
        const subject = rateLimitSubject(config.rateLimit, viewer ?? (token ? { id: token.userId } as Viewer : null), clientIp);
        if (!subject) throw new ActionError("요청을 확인할 수 없습니다.", { status: 400, code: "UNKNOWN_CLIENT" });
        const { allowed, retryAfter } = await consumeRateLimit(`api:${config.name}`, subject, config.rateLimit.limit, config.rateLimit.window);
        if (!allowed) {
          return errorResponse(
            new ActionError("요청이 너무 많습니다. 잠시 후 다시 시도해주세요.", { status: 429, code: "RATE_LIMITED" }),
            { "Retry-After": String(retryAfter) },
          );
        }
      }

      const input = validateInput(config.input, await readInput(request));
      const params = (route?.params ? await route.params : {}) as P;
      const result = await runWithLogContext({ userId: viewer?.id ?? token?.userId }, () => config.handler({ request, input, params, viewer, token } as ApiContext<any, P>));
      if (result instanceof Response) return result;
      return NextResponse.json({ success: true, type: "success", message: "", data: result ?? null });
    } catch (error) {
      if (error instanceof ActionError) return errorResponse(error);
      log.error("api.failed", { error });
      return errorResponse(new ActionError(INTERNAL_ERROR_MESSAGE, { status: 500, code: "INTERNAL_ERROR" }));
    }
  };

  // 앞단 프록시가 x-request-id 헤더를 붙였으면 그 값을 이어 쓰고, 없으면 새로 만든다. 이 API가 실행되는 동안의 로그가 이 값으로 묶인다.
  return (request: NextRequest, route?: { params?: Promise<P> }) => runWithLogContext(
    { requestId: request.headers.get("x-request-id") || randomUUID(), action: config.name },
    () => run(request, route),
  );
}

export { ActionError };
