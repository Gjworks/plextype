import type { MetadataRoute } from "next";
import { buildWebManifest } from "@/core/utils/pwa/manifest";

export const dynamic = "force-dynamic";

// 기본 매니페스트. 밝은 테마용은 /manifest-light.webmanifest이며 고르는 규칙은 @/core/utils/pwa/iconTheme에 있다.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  return buildWebManifest("dark");
}
