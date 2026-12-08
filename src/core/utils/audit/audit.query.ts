import prisma, { Prisma } from "@/core/utils/db/prisma";

export type AuditLogInsert = {
  action: string;
  actorId: number | null;
  actorName: string | null;
  targetType: string | null;
  targetId: string | null;
  summary: string | null;
  metadata: Prisma.InputJsonValue | null;
  ip: string | null;
};

export type AuditLogFilter = {
  page: number;
  pageSize: number;
  // 동작 이름의 앞부분(예: "user."). 비우면 전체.
  action?: string;
  // 행위자의 아이디. 비우면 전체.
  actorName?: string;
};

export const insertAuditLogQuery = (data: AuditLogInsert) => prisma.auditLog.create({
  data: { ...data, metadata: data.metadata ?? Prisma.DbNull },
});

export const findAuditLogsQuery = async ({ page, pageSize, action, actorName }: AuditLogFilter) => {
  const where: Prisma.AuditLogWhereInput = {
    ...(action ? { action: { startsWith: action } } : {}),
    ...(actorName ? { actorName } : {}),
  };
  const [items, totalCount] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { id: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.auditLog.count({ where }),
  ]);
  return { items, totalCount };
};

// 기준 시각보다 오래된 기록을 지우고 지운 수를 돌려준다.
export const deleteAuditLogsBeforeQuery = async (before: Date) => (
  (await prisma.auditLog.deleteMany({ where: { createdAt: { lt: before } } })).count
);
