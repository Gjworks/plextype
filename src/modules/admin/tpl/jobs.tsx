"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ListChecks, RotateCw, Trash2 } from "lucide-react";
import {
  AdminEmptyState, AdminPage, AdminPanel, AdminStatGrid, adminDangerButtonClass, adminGhostButtonClass,
} from "@/core/components/admin/AdminPageTemplate";
import { formatKstShortDateTime } from "@/core/utils/date/kst";
import { removeFailedJobAdminAction, requeueFailedJobAdminAction, type JobQueueData } from "../actions/job.action";

const headerCellClass = "px-4 py-3 text-left text-[10px] font-bold uppercase tracking-widest text-gray-400";

export default function JobQueueAdmin({ data }: { data: JobQueueData }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  const run = (action: typeof requeueFailedJobAdminAction, jobId: string) => {
    setMessage("");
    startTransition(async () => {
      const result = await action({ jobId });
      setMessage(result.message);
      router.refresh();
    });
  };

  return (
    <AdminPage
      eyebrow="Site"
      title="작업 큐"
      description="응답 뒤로 미룬 작업과 예약 작업의 처리 상태입니다. 재시도를 다 쓰고 실패한 작업은 원인을 고친 뒤 다시 실행하거나 지웁니다."
      icon={<ListChecks size={13} />}
    >
      <AdminStatGrid
        items={[
          { label: "대기", value: data.stats.ready, caption: "바로 실행할 작업" },
          { label: "지연·재시도", value: data.stats.delayed, caption: "시각을 기다리는 작업" },
          { label: "실행 중", value: data.stats.processing },
          { label: "실패", value: data.stats.failed, caption: "재시도를 다 쓴 작업" },
        ]}
      />
      {message && <p role="status" className="text-sm text-gray-500 dark:text-dark-400">{message}</p>}
      <AdminPanel title="실패한 작업">
        {data.failed.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px]">
              <thead>
                <tr className="border-b border-gray-100 dark:border-dark-800">
                  <th className={`w-48 ${headerCellClass}`}>Job</th>
                  <th className={headerCellClass}>Error</th>
                  <th className={`w-20 ${headerCellClass}`}>Runs</th>
                  <th className={`w-40 ${headerCellClass}`}>Failed</th>
                  <th className={`w-56 ${headerCellClass}`}>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.failed.map((job) => (
                  <tr key={job.id} className="border-b border-gray-100 last:border-b-0 dark:border-dark-800">
                    <td className="px-4 py-4 text-sm font-medium text-gray-700 dark:text-dark-200">{job.name}</td>
                    <td className="px-4 py-4 text-sm break-all text-gray-500">{job.error}</td>
                    <td className="px-4 py-4 text-sm text-gray-500">{job.attempt}</td>
                    <td className="px-4 py-4 text-sm text-gray-500">{formatKstShortDateTime(job.failedAt)}</td>
                    <td className="px-4 py-4">
                      <div className="flex gap-2">
                        <button type="button" disabled={pending} className={adminGhostButtonClass} onClick={() => run(requeueFailedJobAdminAction, job.id)}>
                          <RotateCw size={14} />
                          다시 실행
                        </button>
                        <button type="button" disabled={pending} className={adminDangerButtonClass} onClick={() => run(removeFailedJobAdminAction, job.id)}>
                          <Trash2 size={14} />
                          삭제
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <AdminEmptyState title="실패한 작업이 없습니다." />
        )}
      </AdminPanel>
    </AdminPage>
  );
}
