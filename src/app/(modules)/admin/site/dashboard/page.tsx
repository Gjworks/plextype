import { redirect } from "next/navigation";

// 대시보드 배치는 관리자 메인에서 바로 편집한다. 이 주소는 편집기를 연 채로 관리자 메인을 띄운다.
const Page = () => {
  redirect("/admin?dashboard=edit");
};

export default Page;
