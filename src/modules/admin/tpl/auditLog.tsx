"use client";

import { useRouter } from "next/navigation";
import PageNavigation from "@/core/components/nav/PageNavigation";
import { formatKstShortDateTime } from "@/core/utils/date/kst";
import type { AuditLogListData } from "@/modules/admin/actions/audit.action";

const headerCellClass = "px-4 py-3 text-left text-[10px] font-bold uppercase tracking-widest text-gray-400";
const inputClass =
  "h-9 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-700 outline-none transition-all duration-200 focus:border-gray-300 focus:ring-4 focus:ring-gray-100/70 dark:border-dark-700 dark:bg-dark-900 dark:text-dark-100 dark:focus:border-dark-600 dark:focus:ring-dark-800/35 sm:w-48";
const buttonClass =
  "inline-flex h-9 items-center justify-center rounded-xl border border-gray-200 bg-white px-3.5 text-xs font-medium text-gray-600 transition-all duration-200 hover:border-gray-300 hover:bg-gray-100 hover:text-gray-950 hover:ring-4 hover:ring-gray-100/70 dark:border-dark-700 dark:bg-dark-900 dark:text-dark-300 dark:hover:border-dark-600 dark:hover:bg-dark-800 dark:hover:text-dark-100 dark:hover:ring-dark-800/35";

const AuditLogAdmin = ({
  items,
  navigation,
  filter,
  errorMessage,
}: {
  items: AuditLogListData["items"];
  navigation: AuditLogListData["navigation"];
  filter: { action: string; actor: string };
  errorMessage: string | null;
}) => {
  const router = useRouter();

  // 거르는 조건을 유지한 채 페이지만 바꾼다.
  const moveToPage = (page: number) => {
    const params = new URLSearchParams();
    if (filter.action) params.set("action", filter.action);
    if (filter.actor) params.set("actor", filter.actor);
    params.set("page", String(page));
    router.push(`/admin/site/audit?${params.toString()}`);
  };

  return (
    <div className="max-w-screen-2xl mx-auto px-3 py-8 md:px-5 md:py-10 dark:text-dark-100">
      <div className="mb-8">
        <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">Audit Log</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-gray-900 dark:text-dark-100">감사 로그</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-gray-500">
          회원 편집·삭제, 설정 변경처럼 되돌리기 어려운 동작을 누가 언제 했는지 확인합니다.
        </p>
      </div>

      <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="text-sm text-gray-400">
          {errorMessage ?? `전체 ${navigation.totalCount}개 중 ${items.length}개를 표시하고 있습니다.`}
        </div>
        <form method="get" action="/admin/site/audit" className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input name="action" defaultValue={filter.action} placeholder="동작 (예: user.)" aria-label="동작" className={inputClass} />
          <input name="actor" defaultValue={filter.actor} placeholder="행위자 아이디" aria-label="행위자 아이디" className={inputClass} />
          <button type="submit" className={buttonClass}>조회</button>
        </form>
      </div>

      <div className="overflow-hidden rounded-md border border-gray-100 bg-white shadow-sm shadow-gray-100 dark:border-dark-800 dark:bg-dark-900 dark:shadow-black/20">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px]">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50/80 dark:border-dark-800 dark:bg-dark-950/70">
                <th className={`w-40 ${headerCellClass}`}>Time</th>
                <th className={`w-36 ${headerCellClass}`}>Actor</th>
                <th className={`w-44 ${headerCellClass}`}>Action</th>
                <th className={`w-40 ${headerCellClass}`}>Target</th>
                <th className={headerCellClass}>Summary</th>
                <th className={`w-36 ${headerCellClass}`}>IP</th>
              </tr>
            </thead>
            <tbody>
              {items.length > 0 ? (
                items.map((item) => (
                  <tr
                    key={item.id}
                    className="border-b border-gray-100 transition-colors last:border-b-0 hover:bg-gray-100/70 dark:border-dark-800 dark:hover:bg-white/[0.04]"
                  >
                    <td className="px-4 py-4 text-sm text-gray-500">{formatKstShortDateTime(item.createdAt)}</td>
                    <td className="px-4 py-4 text-sm text-gray-700 dark:text-dark-200">{item.actorName || "시스템"}</td>
                    <td className="px-4 py-4">
                      <span className="inline-flex rounded-md bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-600 dark:bg-dark-800 dark:text-dark-300">
                        {item.action}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-sm text-gray-500">
                      {item.targetType ? `${item.targetType}${item.targetId ? ` #${item.targetId}` : ""}` : "-"}
                    </td>
                    <td className="px-4 py-4">
                      <div className="text-sm font-medium leading-6 text-gray-700 dark:text-dark-200">{item.summary || "-"}</div>
                      {item.metadata != null && (
                        <div className="mt-1 line-clamp-2 break-all text-xs text-gray-400">{JSON.stringify(item.metadata)}</div>
                      )}
                    </td>
                    <td className="px-4 py-4 text-sm text-gray-500">{item.ip || "-"}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-sm text-gray-400">
                    조회된 기록이 없습니다.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {navigation.totalPages > 0 && (
        <div className="mt-6 flex justify-center">
          <PageNavigation page={navigation.page} totalPages={navigation.totalPages} onPageChange={moveToPage} />
        </div>
      )}
    </div>
  );
};

export default AuditLogAdmin;
