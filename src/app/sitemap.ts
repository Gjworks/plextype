import type { MetadataRoute } from "next";
import { getPublicSitemapEntriesAction } from "@/modules/admin/actions/settings.action";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const result = await getPublicSitemapEntriesAction();
  const siteUrl = result.data?.siteUrl || "http://localhost:3000";
  const baseUrl = siteUrl.endsWith("/") ? siteUrl.slice(0, -1) : siteUrl;
  const entries = result.data?.entries || [];

  return entries.map((entry) => ({
    url: `${baseUrl}${entry.url.startsWith("/") ? entry.url : `/${entry.url}`}`,
    // 수정 시각을 모르는 항목은 비운다. 요청 시각을 넣으면 매번 바뀐 것처럼 보여 검색엔진이 이 값을 믿지 않게 된다.
    lastModified: entry.updatedAt || undefined,
    changeFrequency: entry.url.startsWith("/posts/") ? "weekly" : "monthly",
    priority: entry.url === "/" ? 1 : entry.url.startsWith("/posts/") ? 0.7 : 0.8,
  }));
}
