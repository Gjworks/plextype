"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionError, defineAction } from "@/core/action/defineAction";
import type { SettingsDefinition } from "@/core/utils/settings/define";
import { getSettings, getSettingsDefinitions, saveSettings } from "@/core/utils/settings/store";

export type ExtensionSettingsView = SettingsDefinition & { values: Record<string, string | number | boolean> };

// 선언된 설정 묶음과 현재 값을 돌려준다. 관리자의 확장 설정 화면이 이 값으로 폼을 그린다.
export const getExtensionSettingsAdminAction = defineAction({
  name: "extensionSettings.list",
  auth: "admin",
  handler: async () => {
    const data: ExtensionSettingsView[] = await Promise.all(
      getSettingsDefinitions().map(async (definition) => ({ ...definition, values: await getSettings(definition) })),
    );
    return { success: true, type: "success" as const, message: "확장 설정 조회 성공", data };
  },
});

// 한 묶음의 설정을 저장한다. 값 하나라도 선언과 맞지 않으면 아무것도 저장하지 않는다.
export const updateExtensionSettingsAdminAction = defineAction({
  name: "extensionSettings.update",
  auth: "admin",
  input: z.object({ group: z.string().min(1).max(45), values: z.record(z.string(), z.unknown()) }),
  audit: ({ input }) => ({ targetType: "settings", targetId: input.group, summary: "확장 설정 변경", metadata: { values: input.values } }),
  handler: async ({ input }) => {
    const definition = getSettingsDefinitions().find((item) => item.group === input.group);
    if (!definition) throw new ActionError("등록되지 않은 설정입니다.");
    const { saved, fieldErrors } = await saveSettings(definition, input.values);
    if (!saved) throw new ActionError(Object.values(fieldErrors)[0] || "입력값을 확인해주세요.", { fieldErrors });
    revalidatePath("/admin/settings/extensions");
    return { success: true, type: "success" as const, message: `${definition.label} 설정을 저장했습니다.` };
  },
});
