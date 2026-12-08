"use server";

import { wrapAction } from "@/core/action/wrapAction";
import { revalidatePath } from "next/cache";
import { getUserSessionAction } from "@/modules/user/actions/user.action";
import { getSettingsByKeysQuery, upsertSettingsQuery } from "@/core/utils/settings/settings.query";
import { isDashboardLayoutShape } from "../dashboard/layout";

// 관리자 대시보드의 위젯 배치. 사이트에 하나만 두며 모든 관리자가 같은 배치를 본다.
// 값은 dashboard/layout.ts의 DashboardLayout을 JSON으로 적은 문자열이다.
const DASHBOARD_LAYOUT_KEY = "admin.dashboard.layout";

type DashboardLayoutResult = { success: boolean; message: string; data?: string | null };

// 저장된 배치가 없으면 data가 null이다. 어떤 위젯이 설치돼 있는지는 화면이 알고 있으므로 해석은 화면(parseDashboardLayout)이 한다.
export async function getDashboardLayoutAdminAction(): Promise<DashboardLayoutResult> {
  const session = await getUserSessionAction();
  if (!session?.data?.isAdmin) return { success: false, message: "관리자 권한이 필요합니다." };
  try {
    const [record] = await getSettingsByKeysQuery([DASHBOARD_LAYOUT_KEY]);
    return { success: true, message: "", data: record?.value || null };
  } catch {
    return { success: false, message: "대시보드 배치를 불러오지 못했습니다." };
  }
}

async function saveDashboardLayoutAdminActionImpl(layout: string): Promise<DashboardLayoutResult> {
  const session = await getUserSessionAction();
  if (!session?.data?.isAdmin) return { success: false, message: "관리자 권한이 필요합니다." };
  if (typeof layout !== "string" || !isDashboardLayoutShape(layout)) return { success: false, message: "배치 정보가 올바르지 않습니다." };
  try {
    await upsertSettingsQuery([{ key: DASHBOARD_LAYOUT_KEY, value: layout, group: "admin", label: "관리자 대시보드 배치", isPublic: false }]);
    revalidatePath("/admin");
    return { success: true, message: "대시보드 배치를 저장했습니다.", data: layout };
  } catch {
    return { success: false, message: "대시보드 배치를 저장하지 못했습니다." };
  }
}

// 확장이 액션 이름으로 guard와 트리거를 붙일 수 있게 감싼다(src/core/action/wrapAction.ts). 이벤트 이름은 바꾸지 않는다.
export const saveDashboardLayoutAdminAction = wrapAction("admin.saveDashboardLayoutAdmin", saveDashboardLayoutAdminActionImpl, { audit: true });
