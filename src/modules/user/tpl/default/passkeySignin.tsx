"use client";

import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { PasskeyClientError, signInWithPasskey } from "@/modules/user/passkey/browser";

// 패스키 로그인 화면. 열리면 브라우저의 패스키 선택 창을 바로 띄우고, 닫았거나 브라우저가 막았으면 버튼으로 다시 띄운다.
// 본인 재확인 화면(reverify.tsx)과 같은 구성이다: 수단 하나를 담은 카드와 그 아래의 다른 방법.
// redirectPath: 로그인한 뒤 갈 사이트 안의 경로. signinHref: 다른 방법으로 로그인하러 돌아갈 주소.
const PasskeySignin = ({ redirectPath, signinHref }: { redirectPath: string; signinHref: string }) => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const started = useRef(false);

  const signIn = useCallback(async () => {
    setPending(true);
    setMessage(null);
    try {
      // 홈 화면에 설치해 실행한 경우는 개인 기기이므로 로그인 화면의 선택과 관계없이 로그인을 유지한다(RememberLoginField와 같은 기준).
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      await signInWithPasskey(standalone || undefined);
      await queryClient.invalidateQueries({ queryKey: ["user"] });
      router.replace(redirectPath);
      router.refresh();
    } catch (error) {
      // 회원이 창을 닫은 것은 오류로 알리지 않는다. 버튼으로 다시 시도할 수 있다.
      if (!(error instanceof PasskeyClientError) || error.code !== "cancelled") {
        setMessage(error instanceof PasskeyClientError ? error.message : "패스키로 로그인하지 못했습니다.");
      }
      setPending(false);
    }
  }, [queryClient, redirectPath, router]);

  useEffect(() => {
    // 개발 모드의 이중 실행과 다시 그리기에서 창이 두 번 뜨지 않게 한다.
    if (started.current) return;
    started.current = true;
    void signIn();
  }, [signIn]);

  return (
    <div className="mx-auto w-full max-w-sm">
      <h2 className="!mb-0 text-center !text-2xl font-semibold tracking-[-0.03em] text-gray-950 dark:text-white">패스키로 로그인</h2>
      <p className="mt-2 text-center text-sm text-gray-500 dark:text-dark-300">비밀번호 없이 이 기기로 로그인합니다.</p>

      {message && (
        <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          {message}
        </div>
      )}

      <div className="mt-6 rounded-2xl border border-gray-200 bg-white px-6 py-7 text-center dark:border-dark-800 dark:bg-dark-950">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-gray-100 text-gray-700 dark:bg-dark-800 dark:text-dark-100"><KeyRound size={22} /></div>
        <div className="mt-4 text-base font-semibold text-gray-900 dark:text-white">패스키</div>
        <p className="mt-1.5 text-sm leading-6 text-gray-500 dark:text-dark-300">이 기기의 지문·얼굴 인식이나 화면 잠금으로 확인합니다.</p>
        <button
          type="button"
          onClick={() => void signIn()}
          disabled={pending}
          className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-gray-950 text-sm font-semibold text-white transition-colors hover:bg-gray-800 disabled:cursor-wait disabled:opacity-60 dark:bg-white dark:text-dark-950"
        >
          {pending && <LoaderCircle size={16} className="animate-spin" />}
          {pending ? "기기에서 확인 중" : "패스키 사용"}
        </button>
      </div>

      <div className="mt-6 rounded-2xl border border-gray-200 px-6 py-5 text-sm dark:border-dark-800">
        <div className="font-semibold text-gray-800 dark:text-dark-100">문제가 있나요?</div>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-gray-500 dark:text-dark-300">
          <li><Link href={signinHref} className="font-medium text-gray-800 underline underline-offset-4 hover:text-gray-950 dark:text-dark-100 dark:hover:text-white">다른 방법으로 로그인</Link></li>
        </ul>
      </div>

      <p className="mt-5 text-center text-xs leading-5 text-gray-400 dark:text-dark-400">패스키는 로그인한 뒤 마이페이지의 로그인·보안에서 등록합니다.</p>
    </div>
  );
};

export default PasskeySignin;
