"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionError, defineAction } from "@/core/action/defineAction";
import { secretFieldNames, type SettingsDefinition } from "@/core/utils/settings/define";
import { getSettings, getSettingsDefinitions, saveSettings } from "@/core/utils/settings/store";

// secret 필드의 값은 화면에 보내지 않는다. values에는 빈 문자열을, secretsSet에는 저장된 값이 있는지만 담는다.
export type ExtensionSettingsView = SettingsDefinition & { values: Record<string, string | number | boolean>; secretsSet: Record<string, boolean> };

// 선언된 설정 묶음과 현재 값을 돌려준다. 관리자의 확장 설정 화면이 이 값으로 폼을 그린다.
export const getExtensionSettingsAdminAction = defineAction({
  name: "extensionSettings.list",
  auth: "admin",
  handler: async () => {
    const data: ExtensionSettingsView[] = await Promise.all(
      getSettingsDefinitions().map(async (definition) => {
        const values: Record<string, string | number | boolean> = { ...await getSettings(definition) };
        const secretsSet: Record<string, boolean> = {};
        for (const name of secretFieldNames(definition)) {
          secretsSet[name] = values[name] !== "";
          values[name] = "";
        }
        return { ...definition, values, secretsSet };
      }),
    );
    return { success: true, type: "success" as const, message: "확장 설정 조회 성공", data };
  },
});

// 한 묶음의 설정을 저장한다. 값 하나라도 선언과 맞지 않으면 아무것도 저장하지 않는다.
export const updateExtensionSettingsAdminAction = defineAction({
  name: "extensionSettings.update",
  auth: "admin",
  input: z.object({ group: z.string().min(1).max(45), values: z.record(z.string(), z.unknown()) }),
  audit: ({ input }) => {
    // secret 필드는 값 대신 바꿨는지만 남긴다.
    const secrets = new Set(secretFieldNames(getSettingsDefinitions().find((item) => item.group === input.group) ?? { group: "", label: "", fields: {} }));
    const values = Object.fromEntries(Object.entries(input.values).filter(([name, value]) => !secrets.has(name) || value !== "").map(([name, value]) => [name, secrets.has(name) ? "(변경됨)" : value]));
    return { targetType: "settings", targetId: input.group, summary: "확장 설정 변경", metadata: { values } };
  },
  handler: async ({ input }) => {
    const definition = getSettingsDefinitions().find((item) => item.group === input.group);
    if (!definition) throw new ActionError("등록되지 않은 설정입니다.");
    const { saved, fieldErrors } = await saveSettings(definition, input.values);
    if (!saved) throw new ActionError(Object.values(fieldErrors)[0] || "입력값을 확인해주세요.", { fieldErrors });
    revalidatePath("/admin/settings/extensions");
    return { success: true, type: "success" as const, message: `${definition.label} 설정을 저장했습니다.` };
  },
});
