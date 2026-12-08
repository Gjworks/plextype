"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ActionError, defineAction } from "@/core/action/defineAction";
import { getQueueStats, listFailedJobs, removeFailedJob, requeueFailedJob, type FailedJob } from "@/core/utils/job/queue";

export type JobQueueData = {
  stats: { ready: number; delayed: number; processing: number; failed: number };
  failed: Array<Pick<FailedJob, "id" | "name" | "attempt" | "error" | "failedAt">>;
};

// 큐의 현재 건수와 실패한 작업 목록을 돌려준다. payload는 개인정보가 들어 있을 수 있어 목록에 싣지 않는다.
export const getJobQueueAdminAction = defineAction({
  name: "job.list",
  auth: "admin",
  handler: async () => {
    const [stats, failed] = await Promise.all([getQueueStats(), listFailedJobs()]);
    const data: JobQueueData = {
      stats,
      failed: failed.map(({ id, name, attempt, error, failedAt }) => ({ id, name, attempt, error, failedAt })),
    };
    return { success: true, type: "success" as const, message: "작업 큐 조회 성공", data };
  },
});

const jobIdInput = z.object({ jobId: z.string().min(1).max(64) });

// 실패한 작업을 처음부터 다시 실행하도록 큐에 넣는다.
export const requeueFailedJobAdminAction = defineAction({
  name: "job.requeue",
  auth: "admin",
  input: jobIdInput,
  audit: ({ input }) => ({ targetType: "job", targetId: input.jobId, summary: "실패한 작업 다시 실행" }),
  handler: async ({ input }) => {
    if (!await requeueFailedJob(input.jobId)) throw new ActionError("작업을 찾을 수 없습니다. 이미 처리되었을 수 있습니다.");
    revalidatePath("/admin/site/jobs");
    return { success: true, type: "success" as const, message: "작업을 다시 큐에 넣었습니다." };
  },
});

// 실패한 작업을 실행하지 않고 보관함에서 지운다.
export const removeFailedJobAdminAction = defineAction({
  name: "job.remove",
  auth: "admin",
  input: jobIdInput,
  audit: ({ input }) => ({ targetType: "job", targetId: input.jobId, summary: "실패한 작업 삭제" }),
  handler: async ({ input }) => {
    if (!await removeFailedJob(input.jobId)) throw new ActionError("작업을 찾을 수 없습니다. 이미 처리되었을 수 있습니다.");
    revalidatePath("/admin/site/jobs");
    return { success: true, type: "success" as const, message: "작업을 지웠습니다." };
  },
});
