import extensionHooks from "@extensions/hooks";
import { installedHooks } from "@/packages/installedHooks";
import {
  applyFiltersWith, runGuardsWith,
  type FilterEvents, type GuardEvents, type HookRegistration,
} from "./hooks";

// 실행 순서: 쉬운 설치 패키지(src/packages), 프로젝트 확장(src/extensions). 트리거 허브와 같은 순서다.
const sources: HookRegistration[] = [...installedHooks, extensionHooks];

// 막혔으면 그대로 돌려줄 실패 응답을, 통과했으면 null을 돌려준다.
// 이 이벤트에 등록된 guard가 있는지. guard에 넘길 값을 만드는 비용(로그인 확인 등)을 등록이 있을 때만 치르게 한다.
export const hasGuards = (event: string) => sources.some((source) => (source.guards?.[event]?.length ?? 0) > 0);

export function runGuards<E extends keyof GuardEvents>(event: E, payload: GuardEvents[E]): ReturnType<typeof runGuardsWith>;
export function runGuards(event: string, payload: unknown): ReturnType<typeof runGuardsWith>;
export function runGuards(event: string, payload: unknown) {
  return runGuardsWith(sources, event, payload);
}

export function applyFilters<E extends keyof FilterEvents>(event: E, value: FilterEvents[E]["value"], context: FilterEvents[E]["context"]): Promise<FilterEvents[E]["value"]>;
export function applyFilters<V>(event: string, value: V, context?: unknown): Promise<V>;
export function applyFilters(event: string, value: unknown, context?: unknown) {
  return applyFiltersWith(sources, event, value, context);
}
