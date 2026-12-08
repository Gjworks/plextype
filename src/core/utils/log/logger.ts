// 서버 로그의 단일 출구. 운영에서는 수집기가 읽을 수 있게 한 줄 JSON으로, 개발에서는 읽기 쉬운 형태로 출력한다.
// 서버 전용이다. node:async_hooks를 쓰므로 클라이언트 컴포넌트에서 가져오지 않는다.
import { AsyncLocalStorage } from "node:async_hooks";

export type LogContext = {
  // 한 요청에서 나온 로그를 묶는 값.
  requestId?: string;
  // 실행 중인 액션이나 API의 이름.
  action?: string;
  userId?: number;
};

const storage = new AsyncLocalStorage<LogContext>();

// fn이 실행되는 동안 나오는 모든 로그에 context를 붙인다. 이미 있는 값에 덧붙인다.
export const runWithLogContext = <T>(context: LogContext, fn: () => T): T => storage.run({ ...storage.getStore(), ...context }, fn);
export const getLogContext = (): LogContext => storage.getStore() ?? {};

// 이름에 이 낱말이 든 필드는 값을 가린다. 토큰·비밀번호가 로그로 새는 것을 막는다.
const SENSITIVE_KEY = /pass(word)?|token|secret|authorization|cookie|credential/i;
const REDACTED = "[REDACTED]";
// 순환 참조와 지나치게 큰 객체가 로그를 막지 않게 깊이를 제한한다.
const MAX_DEPTH = 6;

export function redact(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== "object") return typeof value === "bigint" ? value.toString() : value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
  if (depth >= MAX_DEPTH) return "[TRUNCATED]";
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = SENSITIVE_KEY.test(key) ? REDACTED : redact(item, depth + 1);
  }
  return result;
}

type Level = "info" | "warn" | "error";

function write(level: Level, event: string, fields?: Record<string, unknown>) {
  const safeFields = (fields ? redact(fields) : {}) as Record<string, unknown>;
  const context = getLogContext();
  if (process.env.NODE_ENV === "production") {
    console[level](JSON.stringify({ time: new Date().toISOString(), level, event, ...context, ...safeFields }));
    return;
  }
  const scope = [context.action, context.requestId?.slice(0, 8)].filter(Boolean).join(" ");
  console[level](`[${level}] ${event}${scope ? ` (${scope})` : ""}`, ...(Object.keys(safeFields).length ? [safeFields] : []));
}

// event는 "<대상>.<일어난 일>" 형식의 고정된 이름(예: "comment.saved")으로 쓰고, 바뀌는 값은 fields에 넣는다.
// 문구에 값을 섞지 않아야 같은 종류의 로그를 이름으로 모아 볼 수 있다. 오류는 fields.error에 Error 객체로 넘긴다.
export const log = {
  info: (event: string, fields?: Record<string, unknown>) => write("info", event, fields),
  warn: (event: string, fields?: Record<string, unknown>) => write("warn", event, fields),
  error: (event: string, fields?: Record<string, unknown>) => write("error", event, fields),
};
