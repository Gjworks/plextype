// src/utils/trigger/triggerHub.ts
import coreConfig from "@/core/res/config/trigger.json";
import * as coreHandlers from "./triggerHandler";
import { triggerConfig, triggerHandlers } from "@extensions/triggerRegistry";
import { installedTriggers } from "@/packages/installedTriggers";
import { log } from "@/core/utils/log/logger";
import { defineJob } from "@/core/utils/job/define";
import { enqueueJob } from "@/core/utils/job/queue";

// 🌟 전역 캐시
let cachedHandlers: any = null;
let cachedConfig: any = null;

function getValueByPath(obj: any, path: string) {
  return path.split('.').reduce((acc, part) => acc && acc[part], obj);
}

const mergeConfigs = (core: any, user: any) => {
  const merged = { ...core };
  Object.keys(user).forEach((key) => {
    const coreVal = Array.isArray(core[key]) ? core[key] : (core[key] ? [core[key]] : []);
    const userVal = Array.isArray(user[key]) ? user[key] : [user[key]];
    merged[key] = [...coreVal, ...userVal];
  });
  return merged;
};

/**
 * 🌟 초기화 엔진: index.ts만 믿고 갑니다!
 */
async function initializeRegistry() {
  if (cachedHandlers && cachedConfig) return { handlers: cachedHandlers, config: cachedConfig };

  cachedHandlers = { ...coreHandlers, ...triggerHandlers };
  // 실행 순서: 코어, 쉬운 설치 패키지(src/packages), 프로젝트 확장(src/extensions).
  cachedConfig = [...installedTriggers, triggerConfig].reduce(mergeConfigs, coreConfig);

  return { handlers: cachedHandlers, config: cachedConfig };
}

// map을 result에 대어 핸들러에 넘길 data를 만든다.
function mapData(map: Record<string, any>, result: any) {
  const mappedData: any = {};
  Object.keys(map).forEach((key) => {
    const pathOrValue = map[key];
    if (typeof pathOrValue === "string" && pathOrValue.includes("{{")) {
      mappedData[key] = pathOrValue.replace(/{{(.*?)}}/g, (_, p) => getValueByPath(result, p.trim()) || "");
    }
    else if (typeof pathOrValue === "string" && getValueByPath(result, pathOrValue) !== undefined) {
      mappedData[key] = getValueByPath(result, pathOrValue);
    }
    else {
      mappedData[key] = pathOrValue;
    }
  });
  return mappedData;
}

// 등록 하나를 가리키는 이름. 로그에 쓰고, 큐에 넣은 등록을 실행할 때 다시 찾는 데 쓴다.
// 패키지의 등록은 handler가 함수라 name을 주거나 이름 있는 함수를 넘겨야 큐에서 찾을 수 있다.
const registrationName = (config: any): string =>
  typeof config.name === "string" && config.name ? config.name
    : typeof config.handler === "function" ? config.handler.name : String(config.handler ?? "");

type QueuedTrigger = { event: string; handler: string; data: Record<string, any>; result: unknown };

// queue: true로 등록한 핸들러를 작업 큐에서 실행한다. 예외를 그대로 던져 작업의 재시도 규칙을 따르게 한다.
export async function runQueuedTrigger({ event, handler: name, data, result }: QueuedTrigger) {
  const { handlers, config } = await initializeRegistry();
  const registration = (Array.isArray(config[event]) ? config[event] : []).find((item: any) => item.queue === true && registrationName(item) === name);
  const handler = registration && (typeof registration.handler === "function" ? registration.handler : handlers[registration.handler]);
  // 큐에 넣은 뒤 등록이 사라진 경우(패키지 제거 등). 재시도해도 실행할 수 없으므로 실패로 남긴다.
  if (!handler) throw new Error(`Trigger handler is not registered: ${event} / ${name}`);
  await handler(data, { result, queued: true });
}

// 큐에 넣은 트리거 핸들러 하나를 실행하는 작업. 핸들러가 실패하면 30초, 2분, 8분 뒤에 다시 실행한다(job/define.ts).
export const triggerJob = defineJob<QueuedTrigger>({ name: "trigger.run", handler: runQueuedTrigger });

export async function dispatchTrigger(type: string, context: any) {
  const { handlers: allHandlers, config: finalConfig } = await initializeRegistry();

  const configs = finalConfig[type];
  if (!configs || !Array.isArray(configs)) return;

  const { result } = context;

  for (const config of configs) {
    // 패키지의 등록은 map을 생략할 수 있고, handler에 이름 대신 함수를 넘긴다(define.ts).
    const { map = {}, handler: handlerName } = config;
    const mappedData = mapData(map, result);
    const name = registrationName(config);

    // queue: true인 등록은 요청 안에서 실행하지 않고 작업 큐에 넘긴다. 실패하면 재시도되고 서버가 내려가도 남는다.
    // 큐에 넣지 못하면(Redis 장애, 이름 없는 함수) 아래에서 바로 실행한다. 알림이 빠지는 것보다 한 번 늦는 편이 낫다.
    if (config.queue === true) {
      if (name) {
        try {
          // JSON으로 저장되므로 Date는 문자열이 되고 함수·FormData는 빠진다. args는 넘기지 않는다.
          await enqueueJob(triggerJob, { event: type, handler: name, data: mappedData, result: result ?? null });
          continue;
        } catch (err) {
          log.error("trigger.enqueue_failed", { event: type, handler: name, error: err });
        }
      } else {
        log.warn("trigger.queue_needs_name", { event: type });
      }
    }

    const handler = typeof handlerName === "function" ? handlerName : allHandlers[handlerName];
    if (handler) {
      try {
        await handler(mappedData, context);
      } catch (err) {
        log.error("trigger.handler_failed", { event: type, handler: name || "anonymous", error: err });
      }
    }
  }
}
