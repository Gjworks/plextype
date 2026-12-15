"use client";

import { KeyRound, Laptop, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { formatKstShortDateTime } from "@/core/utils/date/kst";
import { deleteMyPasskeyAction, revokeMySessionAction, revokeOtherSessionsAction } from "@/modules/user/actions/security.action";
import type { SecurityOverview } from "@/modules/user/actions/security.type";
import { PasskeyClientError, passkeySupported, registerPasskey } from "@/modules/user/passkey/browser";
import { describeDevice, describeLoginPath } from "@/modules/user/tpl/shared/deviceLabel";

const SECTION_CLASS = "overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-dark-800 dark:bg-dark-950";
const ROW_CLASS = "flex flex-wrap items-center gap-4 px-5 py-4 md:px-7";
const ICON_CLASS = "flex size-10 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-600 dark:bg-dark-800 dark:text-dark-200";
const SECONDARY_BUTTON_CLASS = "rounded-lg border border-gray-200 px-3.5 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-dark-700 dark:text-dark-200 dark:hover:bg-dark-900";
const PRIMARY_BUTTON_CLASS = "rounded-lg bg-gray-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-dark-950";
const INPUT_CLASS = "h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm outline-none focus:border-gray-400 dark:border-dark-700 dark:bg-dark-900 dark:text-dark-100";
const BADGE_CLASS = "rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-medium text-gray-500 dark:bg-dark-800 dark:text-dark-400";

type Notice = { type: "success" | "error"; message: string } | null;

// 로그인·보안 화면의 기본 모양: 로그인된 기기 목록과 패스키 관리. 데이터는 페이지가 넘기고, 바뀐 뒤에는 화면을 새로 그려 다시 받는다.
// framed: 회원 스킨의 마이페이지 틀 안에 그려지는지. 틀이 제목을 그리므로 여기서는 그리지 않는다.
const SecurityView = ({ title, description, framed, overview }: { title: string; description: string; framed: boolean; overview: SecurityOverview }) => {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [notice, setNotice] = useState<Notice>(null);
  const [adding, setAdding] = useState(false);
  const [passkeyName, setPasskeyName] = useState("");
  const [password, setPassword] = useState("");
  // 방금 로그인한 세션이 아니면 서버가 비밀번호를 요구한다. 처음부터 입력란을 보여 한 번에 끝나게 한다.
  const [needsPassword, setNeedsPassword] = useState(!overview.freshLogin);
  const [registering, setRegistering] = useState(false);

  const run = (action: () => Promise<{ success: boolean; message: string }>) => {
    setNotice(null);
    startTransition(async () => {
      const result = await action();
      setNotice({ type: result.success ? "success" : "error", message: result.message });
      if (result.success) router.refresh();
    });
  };

  const addPasskey = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice(null);
    setRegistering(true);
    try {
      await registerPasskey(passkeyName.trim(), needsPassword ? password : undefined);
      setNotice({ type: "success", message: "패스키를 등록했습니다. 다음부터 로그인 화면의 '패스키로 로그인'을 쓸 수 있습니다." });
      setAdding(false);
      setPasskeyName("");
      setPassword("");
      router.refresh();
    } catch (error) {
      const failure = error instanceof PasskeyClientError ? error : null;
      if ((failure as (PasskeyClientError & { serverCode?: string }) | null)?.serverCode === "PASSWORD_REQUIRED") setNeedsPassword(true);
      // 회원이 창을 닫은 것은 오류로 알리지 않는다.
      if (failure?.code !== "cancelled") setNotice({ type: "error", message: failure?.message || "패스키를 등록하지 못했습니다." });
    } finally {
      setRegistering(false);
    }
  };

  const otherSessions = overview.sessions.filter((session) => !session.current).length;

  return (
    <div className="grid gap-6">
      {!framed && (
        <div>
          <div className="text-lg font-semibold text-gray-800 dark:text-dark-100">{title}</div>
          <div className="mt-1 text-sm text-gray-400">{description}</div>
        </div>
      )}

      {notice && (
        <div
          role={notice.type === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm ${notice.type === "error" ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300" : "border-gray-200 bg-gray-50 text-gray-700 dark:border-dark-700 dark:bg-dark-900 dark:text-dark-200"}`}
        >
          {notice.message}
        </div>
      )}

      <section className={SECTION_CLASS}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-5 md:px-7">
          <div>
            <div className="text-sm font-semibold text-gray-800 dark:text-dark-100">로그인된 기기</div>
            <div className="mt-1 text-xs leading-5 text-gray-400">모르는 기기가 있으면 로그아웃시키고 비밀번호를 바꾸세요.</div>
          </div>
          <button type="button" disabled={isPending || otherSessions === 0} onClick={() => run(() => revokeOtherSessionsAction())} className={SECONDARY_BUTTON_CLASS}>
            다른 기기 모두 로그아웃
          </button>
        </div>
        <ul className="divide-y divide-gray-100 border-t border-gray-100 dark:divide-dark-800 dark:border-dark-800">
          {overview.sessions.map((session) => (
            <li key={session.id} className={ROW_CLASS}>
              <span className={ICON_CLASS}>{session.client === "mobile" ? <Smartphone size={18} /> : <Laptop size={18} />}</span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-gray-800 dark:text-dark-100">{describeDevice(session.client, session.userAgent)}</div>
                <div className="mt-0.5 truncate text-xs text-gray-400">
                  {[describeLoginPath(session.client), session.ip, `마지막 사용 ${formatKstShortDateTime(session.lastUsedAt)}`, `로그인 ${formatKstShortDateTime(session.createdAt)}`].filter(Boolean).join(" · ")}
                </div>
              </div>
              {session.current ? (
                <span className={BADGE_CLASS}>지금 기기</span>
              ) : (
                <button type="button" disabled={isPending} onClick={() => run(() => revokeMySessionAction({ sessionId: session.id }))} className={SECONDARY_BUTTON_CLASS}>
                  로그아웃
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {overview.passkeyEnabled && (
        <section className={SECTION_CLASS}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-5 md:px-7">
            <div>
              <div className="text-sm font-semibold text-gray-800 dark:text-dark-100">패스키</div>
              <div className="mt-1 text-xs leading-5 text-gray-400">비밀번호 대신 이 기기의 지문·얼굴 인식이나 화면 잠금으로 로그인합니다.</div>
            </div>
            {!adding && (
              <button
                type="button"
                onClick={() => {
                  if (!passkeySupported()) {
                    setNotice({ type: "error", message: "이 브라우저에서는 패스키를 사용할 수 없습니다." });
                    return;
                  }
                  setNotice(null);
                  setAdding(true);
                }}
                className={PRIMARY_BUTTON_CLASS}
              >
                패스키 추가
              </button>
            )}
          </div>

          {adding && (
            <form onSubmit={addPasskey} className="grid gap-3 border-t border-gray-100 px-5 py-5 dark:border-dark-800 md:px-7">
              <label className="grid gap-1.5">
                <span className="text-xs font-medium text-gray-600 dark:text-dark-300">패스키 이름</span>
                <input value={passkeyName} onChange={(event) => setPasskeyName(event.target.value)} required maxLength={80} placeholder="예: 내 아이폰" autoFocus className={INPUT_CLASS} />
              </label>
              {needsPassword && (
                <label className="grid gap-1.5">
                  <span className="text-xs font-medium text-gray-600 dark:text-dark-300">현재 비밀번호</span>
                  <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" className={INPUT_CLASS} />
                  <span className="text-xs leading-5 text-gray-400">로그인한 지 시간이 지나 본인 확인이 필요합니다. 비밀번호 없이 가입했다면 로그아웃한 뒤 다시 로그인하고 바로 등록하세요.</span>
                </label>
              )}
              <div className="flex gap-2">
                <button type="submit" disabled={registering} className={PRIMARY_BUTTON_CLASS}>{registering ? "기기에서 확인 중" : "이 기기에 등록"}</button>
                <button type="button" disabled={registering} onClick={() => setAdding(false)} className={SECONDARY_BUTTON_CLASS}>취소</button>
              </div>
            </form>
          )}

          {overview.passkeys.length === 0 ? (
            <div className="border-t border-gray-100 px-5 py-10 text-center text-sm text-gray-400 dark:border-dark-800 md:px-7">등록한 패스키가 없습니다.</div>
          ) : (
            <ul className="divide-y divide-gray-100 border-t border-gray-100 dark:divide-dark-800 dark:border-dark-800">
              {overview.passkeys.map((passkey) => (
                <li key={passkey.id} className={ROW_CLASS}>
                  <span className={ICON_CLASS}><KeyRound size={18} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-gray-800 dark:text-dark-100">{passkey.name}</div>
                    <div className="mt-0.5 truncate text-xs text-gray-400">
                      {`등록 ${formatKstShortDateTime(passkey.createdAt)} · ${passkey.lastUsedAt ? `마지막 사용 ${formatKstShortDateTime(passkey.lastUsedAt)}` : "아직 사용하지 않음"}`}
                    </div>
                  </div>
                  <button type="button" disabled={isPending} onClick={() => run(() => deleteMyPasskeyAction({ id: passkey.id }))} className={SECONDARY_BUTTON_CLASS}>
                    삭제
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};

export default SecurityView;
