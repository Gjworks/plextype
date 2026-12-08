// src/app/(extentions)/posts/_actions/category.action.ts
"use server";

import { wrapAction } from "@/core/action/wrapAction";
import { requireAdmin } from "@/core/utils/auth/requireAdmin";
import { revalidatePath } from "next/cache";
import * as query from "./category.query";
import * as category from "./category";
import { ActionState, TreeItem } from "./_type";

export async function getCategoriesAdminAction(
  moduleId: number,
  moduleType: string = "posts",
): Promise<ActionState<TreeItem[]>> {
  const numericModuleId = Number(moduleId);

  if (isNaN(numericModuleId)) {
    return { success: true, message: "유효하지 않은 모듈 ID입니다.", data: [] };
  }

  try {
    await requireAdmin();
    const tree = await category.getCategories(numericModuleId, moduleType);

    return {
      success: true,
      message: tree.length > 0 ? "조회 성공" : "등록된 카테고리가 없습니다.",
      data: tree,
    };
  } catch (error) {
    console.error("카테고리 로드 에러:", error);
    return {
      success: false,
      message: "DB 조회 중 오류가 발생했습니다.",
      data: [],
    };
  }
}

async function addCategoryAdminActionImpl(
  title: string,
  parentId: string | null = null,
  moduleId: number,
  moduleType: string = "posts",
): Promise<ActionState<any>> {
  try {
    await requireAdmin();
    const result = await category.addCategory({
      title,
      parentId,
      moduleId,
      moduleType,
    });

    return {
      success: true,
      message: "카테고리가 추가되었습니다.",
      data: result,
    };
  } catch (error: any) {
    // 외래키 에러(P2003)일 경우 사용자에게 더 친절하게 안내
    console.log(error);
    if (error.code === "P2003") {
      return {
        success: false,
        message: "지정한 부모 카테고리를 찾을 수 없습니다.",
      };
    }

    console.error("❌ addCategoryAction Error:", error);
    return { success: false, message: "카테고리 추가 실패" };
  }
}

async function renameCategoryAdminActionImpl(
  id: string,
  title: string,
): Promise<ActionState<any>> {
  try {
    await requireAdmin();
    const result = await category.renameCategory(parseInt(id), title);
    return { success: true, message: "이름이 변경되었습니다.", data: result };
  } catch (error) {
    return { success: false, message: "이름 변경 실패" };
  }
}

async function removeCategoryAdminActionImpl(
  id: string,
  path?: string,
): Promise<ActionState<null>> {
  try {
    await requireAdmin();
    await category.removeCategory(parseInt(id));
    if (path) revalidatePath(path);
    return { success: true, message: "카테고리가 삭제되었습니다." };
  } catch (error) {
    return { success: false, message: "카테고리 삭제 실패" };
  }
}

async function saveCategoryTreeAdminActionImpl(
  items: TreeItem[],
  moduleType: string = "posts",
  path?: string,
): Promise<ActionState<null>> {
  try {
    await requireAdmin();
    await category.saveCategoryTree(items, moduleType);
    if (path) revalidatePath(path);
    return { success: true, message: "카테고리 구조가 저장되었습니다." };
  } catch (error) {
    console.error("saveCategoryTreeAction Error:", error);
    return { success: false, message: "트리 저장 중 오류가 발생했습니다." };
  }
}

// 확장이 액션 이름으로 guard와 트리거를 붙일 수 있게 감싼다(src/core/action/wrapAction.ts). 이벤트 이름은 바꾸지 않는다.
export const addCategoryAdminAction = wrapAction("posts.addCategoryAdmin", addCategoryAdminActionImpl, { audit: true });
export const renameCategoryAdminAction = wrapAction("posts.renameCategoryAdmin", renameCategoryAdminActionImpl, { audit: true });
export const removeCategoryAdminAction = wrapAction("posts.removeCategoryAdmin", removeCategoryAdminActionImpl, { audit: true });
export const saveCategoryTreeAdminAction = wrapAction("posts.saveCategoryTreeAdmin", saveCategoryTreeAdminActionImpl, { audit: true });
