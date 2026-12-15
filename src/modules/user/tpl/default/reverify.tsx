"use client";

import { KeyRound, LoaderCircle, LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { PasskeyClientError, passkeySupported, reverifyWithPasskey, reverifyWithPassword } from "@/modules/user/passkey/browser";

const CARD_CLASS = "mt-6 rounded-2xl border border-gray-200 bg-white px-6 py-7 text-center dark:border-dark-800 dark:bg-dark-950";
const ICON_CLASS = "mx-auto flex size-12 items-center justify-center rounded-full bg-gray-100 text-gray-700 dark:bg-dark-800 dark:text-dark-100";
const PRIMARY_BUTTON_CLASS = "mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-gray-950 text-sm font-semibold text-white transition-colors hover:bg-gray-800 disabled:cursor-wait disabled:opacity-60 dark:bg-white dark:text-dark-950";
const INPUT_CLASS = "mt-5 h-11 w-full rounded-lg border border-gray-200 bg-white px-3.5 text-left text-sm outline-none focus:border-gray-400 dark:border-dark-700 dark:bg-dark-900 dark:text-dark-100";
const LINK_CLASS = "font-medium text-gray-800 underline underline-offset-4 hover:text-gray-950 disabled:cursor-wait disabled:opacity-60 dark:text-dark-100 dark:hover:text-white";

// "12h"·"30m"·"1d" 같은 설정값을 안내 문구에 쓸 말로 바꾼다. 읽을 수 없는 값은 null.
const intervalLabel = (value: string | null | undefined) => {
  const match = value?.match(/^(\d+)([smhd])$/);
  if (!match) return null;
  return `${match[1]}${{ s: "초", m: "분", h: "시간", d: "일" }[match[2] as "s" | "m" | "h" | "d"]}`;
};

type ReverifyProps = {
  // 확인한 뒤 갈 사이트 안의 경로.
  redirectPath: string;
  // 두 수단을 모두 쓸 수 없을 때 다시 로그인하러 갈 주소.
  signinHref: string;
  // 이 회원이 등록한 패스키가 있는지. 없으면 비밀번호만 받는다.
  hasPasskey: boolean;
  accountId: string;
  nickName: string | null;
  // 관리자 재확인 주기(예: "12h"). 관리자 재확인 때문에 온 화면이 아니면 null.
  adminInterval: string | null;
};

// 본인 재확인 화면. 한 번에 수단 하나만 보인다: 패스키가 있으면 패스키를 먼저 보이고 열리자마자 브라우저의 패스키 창을 띄운다.
// 다른 수단(비밀번호, 다시 로그인)은 카드 아래의 "문제가 있나요?"에서 고른다.
const Reverify = ({ redirectPath, signinHref, hasPasskey, accountId, nickName, adminInterval }: ReverifyProps) => {
  const [method, setMethod] = useState<"passkey" | "password">(hasPasskey ? "passkey" : "password");
  const [pending, setPending] = useState<"passkey" | "password" | "signout" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const started = useRef(false);
  const interval = intervalLabel(adminInterval);

  // 확인 시각은 서버에 남았으므로, proxy가 다시 판단하도록 화면을 새로 불러 이동한다.
  const done = useCallback(() => window.location.replace(redirectPath), [redirectPath]);

  const confirmWithPasskey = useCallback(async () => {
    setPending("passkey");
    setMessage(null);
    try {
      await reverifyWithPasskey();
      done();
    } catch (error) {
      // 회원이 창을 닫은 것은 오류로 알리지 않는다. 버튼으로 다시 시도하거나 다른 수단을 고를 수 있다.
      if (!(error instanceof PasskeyClientError) || error.code !== "cancelled") {
        setMessage(error instanceof PasskeyClientError ? error.message : "패스키로 확인하지 못했습니다.");
      }
      setPending(null);
    }
  }, [done]);

  useEffect(() => {
    // 개발 모드의 이중 실행과 다시 그리기에서 창이 두 번 뜨지 않게 한다.
    if (started.current || !hasPasskey || !passkeySupported()) return;
    started.current = true;
    void confirmWithPasskey();
  }, [confirmWithPasskey, hasPasskey]);

  const confirmWithPassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending("password");
    setMessage(null);
    try {
      await reverifyWithPassword(password);
      done();
    } catch (error) {
      setMessage(error instanceof PasskeyClientError ? error.message : "비밀번호를 확인하지 못했습니다.");
      setPending(null);
    }
  };

  // 비밀번호 없이 가입했고 패스키도 없는 회원은 다시 로그인하는 것이 본인 확인이다.
  const signInAgain = async () => {
    setPending("signout");
    try { await fetch("/api/auth/logout", { method: "POST", credentials: "include" }); }
    finally { window.location.replace(signinHref); }
  };

  const choose = (next: "passkey" | "password") => {
    setMessage(null);
    setMethod(next);
  };

  return (
    <div className="mx-auto w-full max-w-sm">
      <h2 className="!mb-0 text-center !text-2xl font-semibold tracking-[-0.03em] text-gray-950 dark:text-white">본인 확인</h2>
      <p className="mt-2 text-center text-sm text-gray-500 dark:text-dark-300">
        <span className="font-semibold text-gray-800 dark:text-dark-100">{nickName || accountId}</span>
        {nickName && nickName !== accountId ? ` (${accountId})` : ""} 계정으로 로그인되어 있습니다.
      </p>

      {message && (
        <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {message}
        </div>
      )}

      {method === "passkey" ? (
        <div className={CARD_CLASS}>
          <div className={ICON_CLASS}><KeyRound size={22} /></div>
          <div className="mt-4 text-base font-semibold text-gray-900 dark:text-white">패스키</div>
          <p className="mt-1.5 text-sm leading-6 text-gray-500 dark:text-dark-300">이 기기의 지문·얼굴 인식이나 화면 잠금으로 확인합니다.</p>
          <button type="button" onClick={() => void confirmWithPasskey()} disabled={pending !== null} className={PRIMARY_BUTTON_CLASS}>
            {pending === "passkey" && <LoaderCircle size={16} className="animate-spin" />}
            {pending === "passkey" ? "기기에서 확인 중" : "패스키 사용"}
          </button>
        </div>
      ) : (
        <form onSubmit={confirmWithPassword} className={CARD_CLASS}>
          <div className={ICON_CLASS}><LockKeyhole size={22} /></div>
          <div className="mt-4 text-base font-semibold text-gray-900 dark:text-white">비밀번호</div>
          <p className="mt-1.5 text-sm leading-6 text-gray-500 dark:text-dark-300">이 계정의 현재 비밀번호를 입력합니다.</p>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            autoFocus
            autoComplete="current-password"
            placeholder="현재 비밀번호"
            aria-label="현재 비밀번호"
            className={INPUT_CLASS}
          />
          <button type="submit" disabled={pending !== null} className={PRIMARY_BUTTON_CLASS.replace("mt-6", "mt-3")}>
            {pending === "password" && <LoaderCircle size={16} className="animate-spin" />}
            확인
          </button>
        </form>
      )}

      <div className="mt-6 rounded-2xl border border-gray-200 px-6 py-5 text-sm dark:border-dark-800">
        <div className="font-semibold text-gray-800 dark:text-dark-100">문제가 있나요?</div>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-gray-500 dark:text-dark-300">
          {method === "passkey" ? (
            <li><button type="button" onClick={() => choose("password")} disabled={pending !== null} className={LINK_CLASS}>비밀번호로 확인</button></li>
          ) : hasPasskey && (
            <li><button type="button" onClick={() => choose("passkey")} disabled={pending !== null} className={LINK_CLASS}>패스키로 확인</button></li>
          )}
          <li><button type="button" onClick={() => void signInAgain()} disabled={pending !== null} className={LINK_CLASS}>로그아웃하고 다시 로그인</button></li>
        </ul>
      </div>

      <p className="mt-5 text-center text-xs leading-5 text-gray-400 dark:text-dark-400">
        {interval
          ? `관리자 화면에 들어가기 전의 확인입니다. 확인하면 ${interval} 동안 다시 묻지 않습니다.`
          : "중요한 작업 전에 본인인지 다시 확인합니다."}
      </p>
    </div>
  );
};

export default Reverify;
