import { defineApi } from "@/core/action/defineApi";
import { buildWebManifest } from "@/core/utils/pwa/manifest";

export const dynamic = "force-dynamic";

// 밝은 테마용 매니페스트. 기본(/manifest.webmanifest)과 아이콘만 다르다.
export const GET = defineApi({
  name: "pwa.manifestLight",
  auth: "guest",
  handler: async () => new Response(JSON.stringify(await buildWebManifest("light")), {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  }),
});
