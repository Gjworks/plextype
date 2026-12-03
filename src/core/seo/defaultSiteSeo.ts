import type { SiteSeo } from "./siteSeo.types";

// src/extensions/seo.ts가 없는 프로젝트에서 @extensions/seo가 가리키는 기본값.
export const siteSeo: SiteSeo = { pages: {}, noindexPrefixes: [] };
