import type { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";

import { refresh, revokeUserSessions, sign } from "@/core/utils/auth/jwtAuth";
import { getAccessTokenMaxAge, setAuthCookies } from "@/core/utils/auth/authCookies";
import { hashRefreshToken } from "@/core/utils/auth/refreshToken";
import { timeToSeconds } from "@/core/utils/date/timeToSeconds";
import prisma from "@/core/utils/db/prisma";
import redisClient from "@/core/utils/redis/redis";
import { getAuthSettingsRuntimeAction } from "@/modules/user/actions/auth-settings";
import { createLoginNotificationAction } from "@/modules/notification/actions/notification.action";
import { dispatchTrigger } from "@/core/utils/trigger/triggerHub";

export type LoginSessionUser = {
  id: number;
  accountId: string;
  nickName: string;
  isAdmin: boolean | null;
};

export type LoginSessionOptions = {
  // 접속 정보(active_user)를 구분하는 값. proxy가 같은 IP로 접속 유지 시간을 늘린다.
  ip: string;
  // 접속 정보에 남길 로그인 경로(예: "qr"). 생략하면 남기지 않는다.
  source?: string;
  // 로그인 알림에 적을 경로. 생략하면 알림을 보내지 않는다.
  notify?: "web" | "mobile" | "qr";
  // 인증 설정의 값 대신 쓸 리프레시 토큰 수명. 모바일 앱처럼 오래 유지해야 하는 클라이언트가 넘긴다.
  refreshTokenExpiresIn?: string;
  // 회원이 "로그인 유지"를 골랐는지. 인증 설정이 허용할 때만 rememberLoginExpiresIn을 수명으로 쓴다.
  remember?: boolean;
  // 세션 목록에서 기기를 구분할 값. client를 생략하면 source, notify 순으로 쓴다.
  client?: string;
  userAgent?: string | null;
};

// 본인 확인이 끝난 회원에게 로그인 세션을 발급한다. 비밀번호·QR·패키지의 로그인 수단이 모두 이 함수를 쓴다.
// 기기 세션(UserSession) 생성, 토큰 발급, 쿠키 설정, 접속 정보 기록, 로그인 알림을 한 곳에서 해 로그인 경로마다 동작이 갈리지 않게 한다.
// 세션은 기기마다 따로 만들므로 다른 기기의 로그인은 그대로 남는다(동시 로그인을 금지한 사이트는 발급 전에 모두 끝낸다).
// 회원 상태(승인 대기·차단) 검사는 하지 않는다. 부르는 쪽이 먼저 걸러야 한다.
export async function issueLoginSession(response: NextResponse, user: LoginSessionUser, options: LoginSessionOptions) {
  const [authSettings, userGroups] = await Promise.all([
    getAuthSettingsRuntimeAction(),
    prisma.userGroupUser.findMany({ where: { userId: user.id }, select: { groupId: true } }),
  ]);
  const tokenParams = {
    id: user.id,
    accountId: user.accountId,
    isAdmin: user.isAdmin,
    nickName: user.nickName,
    groups: userGroups.map((group) => group.groupId),
  };
  const refreshTokenExpiresIn = options.refreshTokenExpiresIn
    ?? (options.remember && authSettings.rememberLoginEnabled ? authSettings.rememberLoginExpiresIn : authSettings.refreshTokenExpiresIn);
  // 로그인 유지 상한(sessionMaxLifetime)이 있으면 그보다 긴 수명은 주지 않는다. 0은 상한 없음이다.
  const maxLifetimeSeconds = timeToSeconds(authSettings.sessionMaxLifetime);
  const lifetimeSeconds = maxLifetimeSeconds > 0
    ? Math.min(timeToSeconds(refreshTokenExpiresIn), maxLifetimeSeconds)
    : timeToSeconds(refreshTokenExpiresIn);
  const sessionId = randomUUID();

  if (!authSettings.allowConcurrentSessions) await revokeUserSessions(user.id);
  // 만료된 세션은 로그인할 때 치운다. 따로 정리 작업을 두지 않아도 회원당 줄 수가 쌓이지 않는다.
  else await prisma.userSession.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } });

  const [accessToken, refreshToken] = await Promise.all([
    sign({ ...tokenParams, sid: sessionId }, authSettings.accessTokenExpiresIn),
    refresh({ ...tokenParams, sid: sessionId }, `${lifetimeSeconds}s`),
  ]);

  await prisma.userSession.create({
    data: {
      id: sessionId,
      userId: user.id,
      refreshTokenHash: hashRefreshToken(refreshToken),
      lifetimeSeconds,
      expiresAt: new Date(Date.now() + lifetimeSeconds * 1000),
      client: (options.client ?? options.source ?? options.notify ?? null)?.slice(0, 40) ?? null,
      userAgent: options.userAgent?.slice(0, 255) ?? null,
      ip: options.ip.slice(0, 64),
    },
  });

  setAuthCookies(response, {
    accessToken,
    refreshToken,
    accessTokenMaxAge: getAccessTokenMaxAge(authSettings.accessTokenExpiresIn),
    refreshTokenMaxAge: lifetimeSeconds,
  });

  // Redis가 내려가 있어도 로그인은 끝낸다. 접속 정보와 프로필 캐시는 없어도 다시 만들어진다.
  try {
    if (!authSettings.allowConcurrentSessions) {
      const existingKeys = await redisClient.keys(`active_user:${user.id}:*`);
      if (existingKeys.length > 0) await redisClient.del(...existingKeys);
    }

    const loginAt = new Date().toISOString();
    await redisClient.set(
      `active_user:${user.id}:${options.ip}`,
      JSON.stringify(options.source ? { loginAt, source: options.source } : { loginAt }),
      "EX",
      300,
    );
    await redisClient.set(
      `user:profile:${user.id}`,
      JSON.stringify({ nickName: user.nickName, accountId: user.accountId }),
      "EX",
      86400,
    );
  } catch (redisError) {
    console.error("Login Redis Cache Error:", redisError);
  }

  // 로그인 경로(비밀번호·QR·소셜)와 관계없이 세션이 발급되면 알린다. 응답을 기다리게 하지 않는다.
  void dispatchTrigger("auth.signedIn", { result: { userId: user.id, accountId: user.accountId, ip: options.ip, source: options.source ?? options.notify ?? null } });

  if (options.notify) {
    createLoginNotificationAction({ userId: user.id, source: options.notify }).catch((error) => {
      console.error("Login Notification Error:", error);
    });
  }
}
