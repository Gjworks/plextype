// proxy가 요청 경로(쿼리 제외)를 서버 컴포넌트에 넘길 때 쓰는 요청 헤더 이름.
// 서버 컴포넌트와 레이아웃은 자기 주소를 알 방법이 없어, canonical 같은 경로별 메타데이터를 이 값으로 만든다.
export const REQUEST_PATHNAME_HEADER = "x-plextype-pathname";
