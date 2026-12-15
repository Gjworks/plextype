import prisma from "@/core/utils/db/prisma";

export const findPasskeysByUserId = (userId: number) => (
  prisma.userPasskey.findMany({
    where: { userId },
    select: { id: true, credentialId: true, name: true, transports: true, createdAt: true, lastUsedAt: true },
    orderBy: { createdAt: "asc" },
  })
);

export const countPasskeysByUserId = (userId: number) => prisma.userPasskey.count({ where: { userId } });

// 로그인 검증에 쓴다. 공개키와 함께 세션을 발급할 회원 정보를 가져온다.
export const findPasskeyForLogin = (credentialId: string) => (
  prisma.userPasskey.findUnique({
    where: { credentialId },
    select: {
      id: true, publicKey: true, algorithm: true, signCount: true,
      user: { select: { id: true, uuid: true, accountId: true, nickName: true, isAdmin: true, status: true } },
    },
  })
);

export const createPasskey = (data: {
  userId: number; credentialId: string; publicKey: string; algorithm: number; signCount: number; transports: string[]; name: string;
}) => prisma.userPasskey.create({ data, select: { id: true } });

export const markPasskeyUsed = (id: number, signCount: number) => (
  prisma.userPasskey.update({ where: { id }, data: { signCount, lastUsedAt: new Date() } })
);

// userId를 함께 걸어 다른 회원의 패스키 id를 넣어도 지워지지 않게 한다.
export const deletePasskeyOfUser = (id: number, userId: number) => prisma.userPasskey.deleteMany({ where: { id, userId } });

// 패스키 등록 전의 본인 확인에 쓴다.
export const findPasswordAndHandle = (userId: number) => (
  prisma.user.findUnique({ where: { id: userId }, select: { password: true, uuid: true, accountId: true, nickName: true } })
);
