import { getPostsInfoAction } from "./posts.action";
import { getDocumentBySlugAction } from "@modules/document/actions/document.action";
import { getSeoMetadata } from "@/core/utils/helper/matadata"; // 🌟 공통 헬퍼 임포트
import { Metadata } from "next";
import { cache } from "react";
import { getPublicSiteSettingsAction } from "@/modules/admin/actions/settings.action";
import { toPreview } from "@/core/utils/content/preview";

/**
 * 📋 1. 게시판 목록용 SEO 헬퍼
 */
export async function getPostListMetadata(mid: string): Promise<Metadata> {
  const res = await getPostsInfoAction(mid);
  const info = res.data;

  // 🌟 공통 헬퍼에 데이터만 던져줍니다.
  return await getSeoMetadata({
    title: info?.moduleName ?? "게시판",
    description:
      info?.moduleDesc ?? `${info?.moduleName ?? "게시판"}의 게시글 목록입니다.`,
    url: `/posts/${mid}`, // 상대 경로만 전달
  });
}

/**
 * 📖 2. 게시글 상세용 SEO 헬퍼
 */
// 본문에 붙여 넣은 이미지는 썸네일이 주소가 아니라 data: URI(이미지 자체)로 저장된다.
// 링크 미리보기와 검색엔진은 주소만 받으므로 그런 썸네일은 쓰지 않는다.
const toShareableImage = (thumbnail?: string | null) =>
  thumbnail && !thumbnail.startsWith("data:") ? thumbnail : undefined;

// 한 요청 안에서 메타데이터와 구조화 데이터가 같은 글을 읽으므로 조회를 한 번으로 줄인다.
const getPostForSeo = cache((slug: string) => getDocumentBySlugAction(slug));

export async function getPostReadMetadata(
  slug: string,
  mid: string,
): Promise<Metadata> {
  const res = await getPostForSeo(slug);
  const doc = res.data;

  if (!doc) {
    return await getSeoMetadata({ title: "존재하지 않는 게시글입니다.", noindex: true });
  }

  if ((doc as any)._secretLocked || doc.isSecrets) {
    return await getSeoMetadata({
      title: "비밀글입니다.",
      description: "비밀번호가 필요한 게시글입니다.",
      url: `/posts/${mid}/${slug}`,
      type: "article",
      noindex: true,
    });
  }

  const postTitle = doc.title ?? "제목 없음";
  const description = toPreview(doc.content, 150);
  const author = doc.user?.nickName || "작성자";

  // 🌟 상세 페이지도 공통 헬퍼로 포장!
  return await getSeoMetadata({
    title: postTitle,
    // 본문이 비어 있으면(이미지만 있는 글 등) 작성자만 밝힌다.
    description: description || `${author}님의 글`,
    image: toShareableImage(doc.thumbnail),
    url: `/posts/${mid}/${slug}`,
    type: "article",
  });
}

/**
 * 게시글의 구조화 데이터(schema.org Article). 검색 결과에 작성일·작성자·대표 이미지가 표시되는 근거가 된다.
 * 없는 글, 읽을 권한이 없는 글, 비밀글은 null을 돌려준다.
 */
export async function getPostJsonLdAction(
  slug: string,
  mid: string,
): Promise<Record<string, unknown> | null> {
  const [res, settings] = await Promise.all([getPostForSeo(slug), getPublicSiteSettingsAction()]);
  const doc = res.data;
  const siteUrl = settings.data?.siteUrl?.replace(/\/$/, "");

  if (!doc || !siteUrl || (doc as any)._secretLocked || doc.isSecrets) return null;

  const absolute = (path: string) => new URL(path, `${siteUrl}/`).toString();
  const siteName = settings.data?.projectTitle || settings.data?.appName;
  const image = toShareableImage(doc.thumbnail);

  return {
    "@context": "https://schema.org",
    "@type": "Article",
    mainEntityOfPage: absolute(`/posts/${mid}/${slug}`),
    headline: doc.title ?? "제목 없음",
    description: toPreview(doc.content, 150) || undefined,
    image: image ? [absolute(image)] : undefined,
    datePublished: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    dateModified: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
    author: doc.user?.nickName ? { "@type": "Person", name: doc.user.nickName } : undefined,
    publisher: {
      "@type": "Organization",
      name: siteName,
      // 로고를 등록하지 않은 사이트는 항상 배포되는 PWA 아이콘을 쓴다.
      logo: { "@type": "ImageObject", url: absolute(settings.data?.logoPath || "/icon-512.png") },
    },
  };
}
