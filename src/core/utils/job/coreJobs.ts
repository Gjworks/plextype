import { deleteAuditLogsBeforeQuery } from "@/core/utils/audit/audit.query";
import { log } from "@/core/utils/log/logger";
import { triggerJob } from "@/core/utils/trigger/triggerHub";
import { defineJob, defineJobs } from "./define";

const DAY_MS = 24 * 60 * 60 * 1000;
// 감사 로그를 보관하는 기본 일수. 1년이면 연 단위 점검에서 지난 기록을 확인할 수 있다.
const DEFAULT_AUDIT_RETENTION_DAYS = 365;

// AUDIT_LOG_RETENTION_DAYS(일)보다 오래된 감사 로그를 지운다. 0 이하로 두면 지우지 않는다.
export const pruneAuditLogsJob = defineJob({
  name: "audit.prune",
  retries: 1,
  handler: async () => {
    const configured = Number(process.env.AUDIT_LOG_RETENTION_DAYS);
    const days = Number.isFinite(configured) && process.env.AUDIT_LOG_RETENTION_DAYS?.trim() ? configured : DEFAULT_AUDIT_RETENTION_DAYS;
    if (days <= 0) return;
    const removed = await deleteAuditLogsBeforeQuery(new Date(Date.now() - days * DAY_MS));
    log.info("audit.pruned", { removed, days });
  },
});

export const coreJobs = defineJobs({
  jobs: [triggerJob],
  // 새벽 4시는 이용이 가장 적은 시간대다.
  schedules: [{ name: "audit.prune", schedule: { dailyAt: "04:00" }, job: pruneAuditLogsJob }],
});
