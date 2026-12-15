import { NextRequest, NextResponse } from "next/server";

import { clearAuthCookies, setAuthCookies, type AuthCookieTokens } from "@/core/utils/auth/authCookies";
import { verify } from "@/core/utils/auth/jwtAuth";
import { ADMIN_REVERIFY_MESSAGE, adminReverifyRequired } from "@/core/utils/auth/reverify";
import { REVERIFY_REQUIRED_CODE, reverifyHref } from "@/core/utils/auth/reverifyPolicy";
import { rotateRefreshSession } from "@/core/utils/auth/refreshSession";
import redisClient from "@/core/utils/redis/redis";
import { REQUEST_PATHNAME_HEADER } from "@/core/seo/requestPathname";

// sessionId: 액세스 토큰이 속한 기기 세션(UserSession)의 id.
export type ProxySession = { id: string; isAdmin: boolean; sessionId: string };

export type ProxyExtensionContext = {
  // accessToken 쿠키를 코어와 같은 방법으로 검증한 결과. 비로그인·만료·차단 회원은 null.
  // 액세스 토큰이 만료되었으면 refreshToken 쿠키로 갱신한 뒤의 결과를 준다. 한 요청에서 여러 번 불러도 검증과 갱신은 한 번만 한다.
  // 갱신된 쿠키는 확장이 돌려준 응답에도 코어가 실어 보낸다. 다만 확장이 응답을 돌려준 요청의 서버 코드는 갱신 전 쿠키를 받는다.
  getSession: () => Promise<ProxySession | null>;
};

// 세션을 읽으면서 정해진 쿠키 변경. tokens는 갱신된 토큰, clear는 더 쓸 수 없는 리프레시 토큰을 지우라는 뜻이다.
type SessionCookieChange = { tokens: AuthCookieTokens } | { clear: true } | null;
type SessionRead = { session: ProxySession | null; cookieChange: SessionCookieChange };

// 응답을 돌려주면 그 응답으로 요청이 끝나고, 아무것도 돌려주지 않으면 코어가 요청을 통과시킨다.
export type ProxyExtension = (
  request: NextRequest,
  context: ProxyExtensionContext,
) => Response | null | undefined | void | Promise<Response | null | undefined | void>;

// 코어 검사(업로드 rewrite, 출처 검사, /admin·/user 접근 제어, 관리자 재확인)를 모두 통과한 요청만 확장에 넘긴다.
// 확장은 요청을 더 막거나 다른 곳으로 보낼 수 있지만 코어가 막은 요청을 되살릴 수는 없다.
export const createProxy = (extension?: ProxyExtension | null) => async function proxy(request: NextRequest) {
  // 세션은 코어의 접근 제어나 확장이 처음 물을 때 한 번만 읽는다. 아무도 묻지 않은 요청(빌드 자산 등)은 읽지 않는다.
  let read: Promise<SessionRead> | undefined;
  const sessionReader: SessionReader = {
    read: () => (read ??= readSession(request)),
    cookieChange: async () => (read ? (await read).cookieChange : null),
  };
  const response = await handle(request, extension, sessionReader);
  const cookieChange = await sessionReader.cookieChange();
  return cookieChange ? withSessionCookies(response, cookieChange) : response;
};

type SessionReader = {
  read: () => Promise<SessionRead>;
  // 이 요청에서 세션을 읽었을 때만 그 결과의 쿠키 변경을 준다. 읽지 않았으면 null이고 새로 읽지 않는다.
  cookieChange: () => Promise<SessionCookieChange>;
};

const handle = async (request: NextRequest, extension: ProxyExtension | null | undefined, sessionReader: SessionReader): Promise<Response> => {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/storage/uploads/")) {
    const target = request.nextUrl.clone();
    target.pathname = `/api${pathname}`;
    return NextResponse.rewrite(target);
  }

  if (
    isStateChangingRequest(request)
    && !isTrustedInternalRequest(request)
    && !isExternalCallbackRequest(request)
    && !isSameOriginRequest(request)
  ) {
    return NextResponse.json(
      { error: "Invalid request origin" },
      { status: 403 },
    );
  }

  const getSession = async () => (await sessionReader.read()).session;

  // 로그인 화면과 인증 API, 빌드 자산은 코어가 세션을 확인하지 않고 통과시킨다.
  const skipsCoreAccessCheck = pathname.startsWith("/auth")
    || pathname.startsWith("/api/auth")
    || pathname.startsWith("/_next");

  if (!skipsCoreAccessCheck) {
    const session = await getSession();

    if (session) {
      const userIp = getClientIp(request).replace(/^::ffff:/, "");
      const activeKey = `active_user:${session.id}:${userIp}`;

      try {
        await redisClient.expire(activeKey, 300);
      } catch (error) {
        console.error("Proxy Redis Error:", error);
      }
    }

    if (pathname.startsWith("/admin")) {
      if (!session) return NextResponse.redirect(new URL("/auth/signin", request.url));
      if (!session.isAdmin) return NextResponse.redirect(new URL("/access", request.url));
      if (await adminReverifyRequired({ id: Number(session.id), isAdmin: true, sessionId: session.sessionId })) return reverifyResponse(request);
    }

    if (pathname.startsWith("/user") && !session) {
      return NextResponse.redirect(new URL("/auth/signin", request.url));
    }
  }

  // /_next 자산 요청은 화면 하나에 수십 번 오므로 확장을 부르지 않는다.
  if (extension && !pathname.startsWith("/_next")) {
    const response = await extension(request, { getSession });
    if (response) return response;
  }

  // 클라이언트가 같은 이름의 헤더를 보내도 여기서 덮어쓰므로, 서버 컴포넌트는 이 값을 실제 요청 경로로 믿어도 된다.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(REQUEST_PATHNAME_HEADER, pathname);
  // 이 요청에서 토큰을 갱신했으면 서버 컴포넌트와 라우트도 새 토큰을 읽게 요청의 cookie 헤더를 바꾼다.
  // 응답의 Set-Cookie는 다음 요청부터 적용되므로, 이것이 없으면 이번 요청은 로그인하지 않은 것으로 그려진다.
  const cookieChange = await sessionReader.cookieChange();
  if (cookieChange && "tokens" in cookieChange) {
    requestHeaders.set("cookie", replaceRequestCookies(request.headers.get("cookie"), {
      accessToken: cookieChange.tokens.accessToken,
      refreshToken: cookieChange.tokens.refreshToken,
    }));
  }
  return NextResponse.next({ request: { headers: requestHeaders } });
};

export const proxy = createProxy();

// 본인 확인이 오래된 관리자의 /admin 요청. 화면 요청은 재확인 화면으로 보내고 확인한 뒤 원래 주소로 돌아오게 한다.
// 서버 액션 같은 그 밖의 요청은 다른 주소로 보낼 수 없으므로 REVERIFY_REQUIRED로 거절한다.
const reverifyResponse = (request: NextRequest) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return NextResponse.json({ success: false, type: "error", code: REVERIFY_REQUIRED_CODE, message: ADMIN_REVERIFY_MESSAGE, data: null }, { status: 403 });
  }
  // _rsc는 Next.js가 화면 전환 요청에 붙이는 값이라 돌아갈 주소에 남기지 않는다.
  const search = new URLSearchParams(request.nextUrl.search);
  search.delete("_rsc");
  const query = search.toString();
  return NextResponse.redirect(new URL(reverifyHref(`${request.nextUrl.pathname}${query ? `?${query}` : ""}`), request.url));
};

const toSession = (verified: { id?: number; isAdmin?: boolean | null; sid?: string } | null): ProxySession | null => (
  verified?.id ? { id: String(verified.id), isAdmin: Boolean(verified.isAdmin), sessionId: verified.sid ?? "" } : null
);

// 액세스 토큰이 유효하면 그대로 쓰고, 없거나 만료되었으면 리프레시 토큰으로 갱신한다.
// 액세스 토큰 쿠키는 최대 1시간이라, 갱신하지 않으면 그 뒤에 /admin·/user를 바로 여는 회원이 로그인 화면으로 보내진다.
const readSession = async (request: NextRequest): Promise<SessionRead> => {
  try {
    const accessToken = request.cookies.get("accessToken")?.value;
    const session = accessToken ? toSession(await verify(accessToken)) : null;
    if (session) return { session, cookieChange: null };

    const refreshToken = request.cookies.get("refreshToken")?.value;
    if (!refreshToken) return { session: null, cookieChange: null };

    const result = await rotateRefreshSession(refreshToken);
    if (result.status === "rotated") {
      return { session: toSession(await verify(result.accessToken)), cookieChange: { tokens: result } };
    }
    // pending은 다른 요청이 갱신하는 중이라 쿠키를 그대로 둔다. 그 밖의 거절은 다음 요청이 같은 토큰으로 다시 갱신을 시도하지 않게 지운다.
    return { session: null, cookieChange: result.status === "pending" ? null : { clear: true } };
  } catch {
    // 검증·갱신 오류는 비로그인으로 취급하고, 접근 제어가 로그인 화면으로 보낸다.
    return { session: null, cookieChange: null };
  }
};

// 응답이 쿠키를 실을 수 있는 NextResponse일 때만 싣는다. 확장이 돌려준 일반 Response에는 싣지 않으며,
// 그 경우 브라우저는 옛 토큰으로 다음 요청을 보내고 갱신 유예시간(refreshSession.ts) 안에 같은 새 토큰을 받는다.
const withSessionCookies = (response: Response, change: NonNullable<SessionCookieChange>) => {
  const target = response as Response & { cookies?: { set?: unknown } };
  if (typeof target.cookies?.set !== "function") return response;
  if ("tokens" in change) setAuthCookies(target as never, change.tokens);
  else clearAuthCookies(target as never);
  return response;
};

// cookie 헤더에서 지정한 이름의 값만 바꾸고 나머지 쿠키는 그대로 둔다.
const replaceRequestCookies = (header: string | null, values: Record<string, string>) => {
  const kept = (header ?? "").split(";").map((part) => part.trim()).filter((part) => part && !(part.slice(0, part.indexOf("=")) in values));
  return [...kept, ...Object.entries(values).map(([name, value]) => `${name}=${value}`)].join("; ");
};

const getClientIp = (request: NextRequest) => {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return (request as any).ip || request.headers.get("x-real-ip") || "unknown";
};

const CSRF_PROTECTED_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const isStateChangingRequest = (request: NextRequest) => {
  return CSRF_PROTECTED_METHODS.has(request.method.toUpperCase());
};

const isTrustedInternalRequest = (request: NextRequest) => {
  return request.nextUrl.pathname === "/api/internal/service-deploy/notify";
};

// 다른 사이트가 인증 결과를 POST로 돌려주는 주소(예: 애플 로그인의 form_post). 보낸 쪽이 우리 사이트일 수 없어 출처 검사에서 뺀다.
// 이 아래에 두는 라우트는 요청을 믿지 않고 자기 방법(한 번만 쓰는 state 등)으로 직접 확인해야 하며,
// 로그인 쿠키에 기대어 무언가를 바꾸면 안 된다. 출처 검사가 막아 주던 위조 요청이 여기로는 그대로 들어온다.
const isExternalCallbackRequest = (request: NextRequest) => {
  return request.nextUrl.pathname.startsWith("/api/external-callback/");
};

const isSameOriginRequest = (request: NextRequest) => {
  const sourceOrigin = getHeaderOrigin(request.headers.get("origin"))
    ?? getHeaderOrigin(request.headers.get("referer"));

  if (!sourceOrigin) return false;

  return getAllowedOrigins(request).has(sourceOrigin);
};

const getAllowedOrigins = (request: NextRequest) => {
  const origins = new Set<string>([request.nextUrl.origin]);
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host");

  if (host) {
    origins.add(`${forwardedProto || request.nextUrl.protocol.replace(":", "")}://${host}`);
  }

  const defaultUrlOrigin = getHeaderOrigin(process.env.NEXT_PUBLIC_DEFAULT_URL ?? null);
  if (defaultUrlOrigin) origins.add(defaultUrlOrigin);

  return origins;
};

const getHeaderOrigin = (value: string | null) => {
  if (!value || value === "null") return null;

  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
};
