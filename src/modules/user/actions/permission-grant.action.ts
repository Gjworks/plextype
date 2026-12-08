"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionError, defineAction } from "@/core/action/defineAction";
import { getPermissionDefinitions } from "@/core/utils/permission/can";
import { findGrantsByKeysQuery, replaceGrantsQuery } from "@/core/utils/permission/permission.query";
import { getAllGroupsQuery } from "./group.query";

export type PermissionGrantView = {
  key: string;
  label: string;
  description?: string;
  // 로그인한 모든 회원에게 열려 있는지.
  allMembers: boolean;
  groupIds: number[];
};

export type PermissionGrantData = {
  permissions: PermissionGrantView[];
  groups: Array<{ id: number; groupName: string; groupTitle: string }>;
};

// 선언된 기능 권한과 각 권한을 받은 대상, 고를 수 있는 회원 그룹을 돌려준다.
export const getPermissionGrantsAdminAction = defineAction({
  name: "permission.list",
  auth: "admin",
  handler: async () => {
    const definitions = getPermissionDefinitions();
    const [grants, groups] = await Promise.all([
      findGrantsByKeysQuery(definitions.map((definition) => definition.key)),
      getAllGroupsQuery(),
    ]);
    const data: PermissionGrantData = {
      permissions: definitions.map((definition) => {
        const own = grants.filter((grant) => grant.action === definition.key);
        return {
          ...definition,
          allMembers: own.some((grant) => grant.subjectType === "member"),
          groupIds: own.filter((grant) => grant.subjectType === "group" && grant.subjectId != null).map((grant) => grant.subjectId as number),
        };
      }),
      groups: groups.map(({ id, groupName, groupTitle }) => ({ id, groupName, groupTitle })),
    };
    return { success: true, type: "success" as const, message: "기능 권한 조회 성공", data };
  },
});

// 한 기능 권한을 받는 대상을 통째로 바꾼다. 관리자는 부여와 관계없이 항상 통과하므로 대상에 넣지 않는다.
export const updatePermissionGrantAdminAction = defineAction({
  name: "permission.update",
  auth: "admin",
  input: z.object({
    key: z.string().min(1).max(100),
    allMembers: z.boolean(),
    groupIds: z.array(z.number().int().positive()).max(200),
  }),
  audit: ({ input }) => ({
    targetType: "permission", targetId: input.key, summary: "기능 권한 대상 변경",
    metadata: { allMembers: input.allMembers, groupIds: input.groupIds },
  }),
  handler: async ({ input }) => {
    // 선언되지 않은 key를 저장하면 아무도 쓰지 않는 부여가 쌓이고, 나중에 같은 key의 기능이 설치될 때 뜻하지 않게 열린다.
    if (!getPermissionDefinitions().some((definition) => definition.key === input.key)) throw new ActionError("등록되지 않은 권한입니다.");
    const groupIds = [...new Set(input.groupIds)];
    const known = new Set((await getAllGroupsQuery()).map((group) => group.id));
    if (groupIds.some((groupId) => !known.has(groupId))) throw new ActionError("없는 회원 그룹이 포함되어 있습니다.");
    await replaceGrantsQuery(input.key, input.allMembers, groupIds);
    revalidatePath("/admin/user/permissions");
    return { success: true, type: "success" as const, message: "권한을 저장했습니다." };
  },
});
