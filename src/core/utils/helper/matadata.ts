
import type { Metadata } from "next";
import { headers } from "next/headers";
import { REQUEST_PATHNAME_HEADER } from "@/core/seo/requestPathname";
import { findSitePageSeo, isNoindexPath } from "@/core/seo/routeSeo";
import { getPublicSiteSettingsAction, getSeoSettingsRuntimeAction } from "@/modules/admin/actions/settings.action";

interface SeoOptions {
  title?: string;
  description?: string;
  image?: string;
  /** 사이트 루트 기준 경로(예: "/posts/notice"). 넘기면 canonical과 og:url이 이 주소가 된다. */
  url?: string;
  type?: "website" | "article";
  /** true면 관리자 SEO 설정과 무관하게 색인에서 뺀다. */
  noindex?: boolean;
}

export async function getSeoMetadata({
  title,
  description,
  image,
  url,
  type = "website",
  noindex = false,
}: SeoOptions): Promise<Metadata> {
  const [settings, seoSettings] = await Promise.all([
    getPublicSiteSettingsAction(),
    getSeoSettingsRuntimeAction(),
  ]);

  const siteTitle = settings.data?.projectTitle || "Plextype";
  const siteUrl = settings.data?.siteUrl || "http://localhost:3000";
  const baseUrl = siteUrl.endsWith("/") ? siteUrl.slice(0, -1) : siteUrl;
  const pageTitle = title?.trim() || seoSettings.defaultTitle || siteTitle;
  const fullTitle = seoSettings.titleTemplate.includes("%s")
    ? seoSettings.titleTemplate.replace("%s", pageTitle)
    : `${pageTitle} ${seoSettings.titleTemplate}`.trim();
  const metaDescription = description?.trim() || seoSettings.metaDescription;
  // 기본 OG 이미지가 설정되지 않은 사이트도 링크 미리보기에 이미지가 나오도록,
  // 항상 배포되는 PWA 아이콘을 최종 대체값으로 쓴다.
  const imageUrl = image || settings.data?.defaultOgImage || "/icon-512.png";
  // 주소를 모르면 canonical을 내지 않는다. 틀린 canonical은 그 페이지를 다른 페이지의 중복으로 신고하는 것과 같아서
  // 없는 것보다 해롭다.
  const fullUrl = !url
    ? undefined
    : url === "/"
      ? baseUrl
      : `${baseUrl}${url.startsWith("/") ? url : `/${url}`}`;
  const keywords = seoSettings.keywords
    ? seoSettings.keywords.split(",").map((keyword) => keyword.trim()).filter(Boolean)
    : undefined;

  return {
    metadataBase: new URL(baseUrl),
    title: fullTitle,
    description: metaDescription,
    manifest: "/manifest.webmanifest",
    keywords,
    alternates: fullUrl ? { canonical: fullUrl } : undefined,
    robots: {
      index: !noindex && seoSettings.robotsIndex === "index",
      follow: seoSettings.robotsFollow === "follow",
    },
    openGraph: {
      title: fullTitle,
      description: metaDescription,
      url: fullUrl || baseUrl,
      siteName: siteTitle,
      images: [{ url: imageUrl }],
      type,
    },
    twitter: {
      card: seoSettings.twitterCard,
      title: fullTitle,
      description: metaDescription,
      images: [imageUrl],
    },
    // 관리자가 올린 파비콘이 없으면 아이콘을 싣지 않는다. 기본 파비콘은 루트 레이아웃(src/app/layout.tsx)이
    // 테마별로 나눠 선언하며, 여기서 /favicon.ico를 덧붙이면 브라우저가 테마와 무관한 그 파일을 고를 수 있다.
    icons: settings.data?.faviconPath ? { icon: settings.data.faviconPath } : undefined,
  };
}

/**
 * 요청 경로로 만드는 기본 메타데이터. 루트 레이아웃이 쓰며, 자체 generateMetadata가 없는 모든 페이지에 적용된다.
 * 제목·설명은 프로젝트가 등록한 주소별 정보(@extensions/seo)를, 색인 여부는 isNoindexPath를 따른다.
 */
// 구조화 데이터(JSON-LD)에 넣을 사이트 정보. 기능 모듈은 관리자 모듈을 직접 가져오지 않으므로 여기서 받는다.
export async function getSiteIdentity() {
  const { data } = await getPublicSiteSettingsAction();
  return {
    siteUrl: data?.siteUrl?.replace(/\/$/, "") ?? "",
    siteName: data?.projectTitle || data?.appName,
    logoPath: data?.logoPath || "",
  };
}

export async function getRouteSeoMetadata(): Promise<Metadata> {
  // proxy를 거치지 않은 요청(확장 proxy가 직접 응답을 만든 경우 등)에는 경로가 없다.
  const pathname = (await headers()).get(REQUEST_PATHNAME_HEADER);
  if (!pathname) return getSeoMetadata({});

  const page = findSitePageSeo(pathname);
  return getSeoMetadata({
    title: page?.title,
    description: page?.description,
    url: pathname,
    noindex: isNoindexPath(pathname),
  });
}
