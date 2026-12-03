import { headers } from "next/headers";

import JsonLd from "./JsonLd";
import { REQUEST_PATHNAME_HEADER } from "@/core/seo/requestPathname";
import { getPublicSiteSettingsAction } from "@/modules/admin/actions/settings.action";

// 사이트 자체를 설명하는 구조화 데이터. 검색 결과에 표시되는 사이트 이름과 로고의 근거가 된다.
// 구글이 홈에서만 읽으므로 홈 요청에만 내보낸다.
const SiteJsonLd = async () => {
  if ((await headers()).get(REQUEST_PATHNAME_HEADER) !== "/") return null;

  const settings = (await getPublicSiteSettingsAction()).data;
  if (!settings?.siteUrl) return null;

  const siteUrl = settings.siteUrl.replace(/\/$/, "");
  const name = settings.projectTitle || settings.appName;
  // 로고를 등록하지 않은 사이트는 항상 배포되는 PWA 아이콘을 쓴다.
  const logo = new URL(settings.logoPath || "/icon-512.png", `${siteUrl}/`).toString();

  return (
    <JsonLd
      data={{
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "WebSite", "@id": `${siteUrl}/#website`, url: siteUrl, name, publisher: { "@id": `${siteUrl}/#organization` } },
          { "@type": "Organization", "@id": `${siteUrl}/#organization`, url: siteUrl, name, logo },
        ],
      }}
    />
  );
};

export default SiteJsonLd;
