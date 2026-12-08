import "server-only";
import { getClientIp, getViewer } from "@/core/action/viewer";
import { log, redact } from "@/core/utils/log/logger";
import { insertAuditLogQuery } from "./audit.query";

export type AuditEntry = {
  // "<대상>.<동작>" 형식(예: "user.remove", "settings.update"). 관리자 화면이 앞부분으로 거른다.
  action: string;
  // 동작의 대상. targetType은 "user"·"document" 같은 종류, targetId는 그 안의 식별자다.
  targetType?: string;
  targetId?: string | number | null;
  // 목록에 그대로 보이는 한 줄 설명.
  summary?: string;
  // 바뀐 값처럼 나중에 확인할 내용. 비밀번호·토큰 필드는 저장 전에 가린다.
  metadata?: Record<string, unknown>;
  // 행위자. 생략하면 현재 요청의 로그인 회원을 쓴다. 시스템이 한 일은 null을 넘긴다.
  actor?: { id: number; accountId: string } | null;
};

const clip = (value: string | undefined, length: number) => (value ? value.slice(0, length) : null);

// 누가 무엇을 했는지 AuditLog에 남긴다. 관리자 행위와 되돌리기 어려운 변경(삭제, 권한·설정 변경)에 쓴다.
// 기록에 실패해도 예외를 던지지 않는다. 기록 때문에 이미 끝난 동작이 실패로 보이지 않게 하기 위함이며, 실패는 로그에 남는다.
export async function recordAudit(entry: AuditEntry) {
  try {
    const actor = entry.actor === undefined ? await getViewer() : entry.actor;
    await insertAuditLogQuery({
      action: entry.action.slice(0, 100),
      actorId: actor?.id ?? null,
      actorName: clip(actor?.accountId, 100),
      targetType: clip(entry.targetType, 50),
      targetId: entry.targetId === undefined || entry.targetId === null ? null : String(entry.targetId).slice(0, 100),
      summary: clip(entry.summary, 255),
      metadata: entry.metadata ? (redact(entry.metadata) as object) : null,
      ip: clip((await getClientIp().catch(() => null)) ?? undefined, 64),
    });
  } catch (error) {
    log.error("audit.record_failed", { action: entry.action, error });
  }
}
