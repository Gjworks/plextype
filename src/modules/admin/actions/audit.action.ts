"use server";

import { z } from "zod";
import { defineAction } from "@/core/action/defineAction";
import { findAuditLogsQuery } from "@/core/utils/audit/audit.query";

const PAGE_SIZE = 30;

export type AuditLogListItem = {
  id: number;
  action: string;
  actorName: string | null;
  targetType: string | null;
  targetId: string | null;
  summary: string | null;
  metadata: unknown;
  ip: string | null;
  createdAt: string;
};

export type AuditLogListData = {
  items: AuditLogListItem[];
  navigation: { totalCount: number; totalPages: number; page: number; listCount: number };
};

// 감사 로그를 최신순으로 돌려준다. action은 동작 이름의 앞부분, actorName은 행위자의 아이디로 거른다.
export const getAuditLogListAdminAction = defineAction({
  name: "audit.list",
  auth: "admin",
  input: z.object({
    page: z.coerce.number().int().positive().catch(1),
    action: z.string().trim().max(100).optional(),
    actorName: z.string().trim().max(100).optional(),
  }),
  handler: async ({ input }) => {
    const { items, totalCount } = await findAuditLogsQuery({
      page: input.page, pageSize: PAGE_SIZE, action: input.action || undefined, actorName: input.actorName || undefined,
    });
    const data: AuditLogListData = {
      items: items.map((item) => ({ ...item, createdAt: item.createdAt.toISOString() })),
      navigation: { totalCount, totalPages: Math.ceil(totalCount / PAGE_SIZE), page: input.page, listCount: items.length },
    };
    return { success: true, type: "success" as const, message: "감사 로그 조회 성공", data };
  },
});
