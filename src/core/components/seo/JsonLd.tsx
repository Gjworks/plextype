// 검색엔진이 읽는 구조화 데이터(schema.org JSON-LD)를 내보낸다.
// "<"를 이스케이프해, 데이터에 "</script>"가 들어 있어도 스크립트 태그가 닫히지 않게 한다.
const JsonLd = ({ data }: { data: Record<string, unknown> }) => {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
};

export default JsonLd;
