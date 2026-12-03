import { siteSeo } from "@extensions/seo";
import type { SitePageSeo, SiteSitemapEntry } from "./siteSeo.types";

// 로그인이 필요하거나 방문자마다 내용이 다른 코어 화면. 검색 결과에 나올 이유가 없다.
const coreNoindexPrefixes = ["/admin", "/auth", "/user"];

// 게시판의 글쓰기·수정·삭제 화면. 게시판 목록(/posts/<mid>)과 글 본문(/posts/<mid>/<slug>)은 색인 대상이다.
const postFormPath = /^\/posts\/[^/]+\/(create|[^/]+\/(edit|delete))$/;

const isUnder = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** 주소가 검색엔진 색인 제외 대상인지 판단한다. */
export const isNoindexPath = (pathname: string) => {
  if (siteSeo.pages[pathname]?.noindex) return true;
  if (postFormPath.test(pathname)) return true;
  return [...coreNoindexPrefixes, ...siteSeo.noindexPrefixes].some((prefix) => isUnder(pathname, prefix));
};

/** 프로젝트가 등록한 주소별 검색 노출 정보. 등록하지 않은 주소는 undefined. */
export const findSitePageSeo = (pathname: string): SitePageSeo | undefined => siteSeo.pages[pathname];

/** 프로젝트가 등록한 주소 중 사이트맵에 넣을 주소. */
export const getSitePageSitemapPaths = () => Object.keys(siteSeo.pages).filter((pathname) => !isNoindexPath(pathname));

/** 프로젝트가 DB에서 만들어 주는 사이트맵 항목. 조회에 실패해도 사이트맵 전체가 비지 않도록 빈 목록으로 대신한다. */
export const getSiteDynamicSitemapEntries = async (): Promise<SiteSitemapEntry[]> => {
  try {
    return (await siteSeo.getSitemapEntries?.()) ?? [];
  } catch (error) {
    console.error("getSiteDynamicSitemapEntries Error:", error);
    return [];
  }
};
