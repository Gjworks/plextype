import prisma from "@/core/utils/db/prisma";

// 회원의 기기 세션(UserSession) 조회와 삭제. 토큰 검증과 갱신이 쓰는 조회는 src/core/utils/auth에 있다.

// 만료되지 않은 세션만 돌려준다. 만료된 줄은 다음 로그인 때 지워지므로 목록에 보이지 않게 한다.
export const findActiveSessionsByUserId = (userId: number) => (
  prisma.userSession.findMany({
    where: { userId, expiresAt: { gt: new Date() } },
    select: { id: true, client: true, userAgent: true, ip: true, createdAt: true, lastUsedAt: true, expiresAt: true },
    orderBy: { lastUsedAt: "desc" },
  })
);

// userId를 함께 걸어 다른 회원의 세션 id를 넣어도 지워지지 않게 한다.
export const deleteSessionOfUser = (id: string, userId: number) => prisma.userSession.deleteMany({ where: { id, userId } });

export const deleteOtherSessionsOfUser = (userId: number, keepId: string) => (
  prisma.userSession.deleteMany({ where: { userId, id: { not: keepId } } })
);
