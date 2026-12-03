/** 고정 주소 페이지 하나의 검색 노출 정보. */
export type SitePageSeo = {
  /** 제목. 관리자 SEO 설정의 제목 템플릿이 붙는다. 비우면 사이트 기본 제목을 쓴다. */
  title?: string;
  /** 검색 결과와 링크 미리보기에 보이는 설명. 비우면 관리자 SEO 설정의 기본 설명을 쓴다. */
  description?: string;
  /** true면 검색엔진 색인과 사이트맵에서 뺀다. */
  noindex?: boolean;
};

/** 프로젝트가 코어에 알려 주는 검색 노출 정보. `src/extensions/seo.ts`가 내보낸다. */
export type SiteSeo = {
  /** 주소(예: "/about")별 정보. 자체 generateMetadata가 없는 페이지에 적용되고, noindex가 아닌 주소는 사이트맵에 들어간다. */
  pages: Record<string, SitePageSeo>;
  /** 이 주소와 그 하위 주소 전체를 색인에서 뺀다. 코어가 이미 빼는 주소(coreNoindexPrefixes)는 적지 않는다. */
  noindexPrefixes: string[];
  /** DB에서 오는 공개 주소(상품 상세 등)를 사이트맵에 더한다. 게시판과 게시글은 코어가 넣으므로 돌려주지 않는다. */
  getSitemapEntries?: () => Promise<SiteSitemapEntry[]>;
};

export type SiteSitemapEntry = {
  /** 사이트 루트 기준 경로. */
  url: string;
  /** 내용이 마지막으로 바뀐 시각. 모르면 null. */
  updatedAt: Date | null;
};
