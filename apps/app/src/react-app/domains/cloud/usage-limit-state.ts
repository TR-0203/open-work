import { z } from "zod";
import {
  INFERENCE_WINDOW_TYPES,
  OPENWORK_MODELS_ALLOWANCE_ERROR_CODE,
  OPENWORK_MODELS_ALLOWANCE_MESSAGE,
  OPENWORK_MODELS_ALLOWANCE_SOURCE,
  isInferenceWindowType,
  type InferenceWindowType,
} from "@openwork/types/den/inference";

export const openWorkModelsLimitSchema = z.object({
  windowType: z.enum(INFERENCE_WINDOW_TYPES).nullable(),
  resetAt: z.iso.datetime().nullable(),
});
export type OpenWorkModelsLimit = z.infer<typeof openWorkModelsLimitSchema>;

function field(value: unknown, key: string): unknown {
  return value && typeof value === "object" && key in value ? Reflect.get(value, key) : undefined;
}

function header(headers: unknown, name: string): string | null {
  if (headers instanceof Headers) return headers.get(name);
  if (!headers || typeof headers !== "object") return null;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name && typeof value === "string") return value;
  }
  return null;
}

function allowanceBody(value: unknown): boolean {
  if (typeof value !== "string" || value.length > 16_384) return false;
  const start = value.indexOf("{");
  if (start < 0) return false;
  try {
    const parsed: unknown = JSON.parse(value.slice(start));
    const error = field(parsed, "error");
    return field(error, "code") === OPENWORK_MODELS_ALLOWANCE_ERROR_CODE && field(error, "source") === OPENWORK_MODELS_ALLOWANCE_SOURCE;
  } catch {
    return false;
  }
}

export function parseOpenWorkModelsLimitError(value: unknown, now = Date.now()): OpenWorkModelsLimit | null {
  const records = [value, field(value, "data"), field(value, "cause"), field(field(value, "cause"), "data")];
  const statuses = records.flatMap((record) => [field(record, "statusCode"), field(record, "status")]).filter((status) => typeof status === "number");
  if (statuses.some((status) => status !== 429)) return null;
  for (const record of records) {
    const headers = field(record, "responseHeaders");
    const marked = header(headers, "x-openwork-error-code") === OPENWORK_MODELS_ALLOWANCE_ERROR_CODE
      && header(headers, "x-openwork-usage-state") === "blocked";
    const body = allowanceBody(field(record, "responseBody")) || allowanceBody(field(record, "message"));
    const http429 = statuses.includes(429) || /\bHTTP 429\b/.test(String(field(record, "message") ?? ""));
    const gatewayMessage = field(record, "message") === OPENWORK_MODELS_ALLOWANCE_MESSAGE;
    if (!(http429 && (marked || body)) && !gatewayMessage) continue;
    const windowType = header(headers, "x-openwork-limit-window-type");
    const resetHeader = header(headers, "x-openwork-limit-reset-at");
    const retryAfter = Number(header(headers, "retry-after") ?? NaN);
    const resetAt = resetHeader && Number.isFinite(Date.parse(resetHeader)) ? new Date(Date.parse(resetHeader)).toISOString()
      : Number.isFinite(retryAfter) && retryAfter > 0 ? new Date(now + retryAfter * 1000).toISOString() : null;
    return { windowType: isInferenceWindowType(windowType) ? windowType : null, resetAt };
  }
  return null;
}

export function usageLimitResetPhrase(resetAt: string | null | undefined, now = Date.now()): string | null {
  const at = resetAt ? Date.parse(resetAt) : NaN;
  if (!Number.isFinite(at) || at <= now) return null;
  const minutes = Math.ceil((at - now) / 60_000);
  if (minutes < 60) return `在 ${minutes} 分钟后`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `在 ${hours} 小时后`;
  return `于${new Date(at).toLocaleDateString("zh-CN", { weekday: "long" })}`;
}

const windowNames: Record<InferenceWindowType, string> = {
  five_hour: "5 小时额度", weekly: "每周额度", monthly: "每月额度",
};

export function openWorkModelsLimitCopy(limit: OpenWorkModelsLimit, workspaceName: string | null, now = Date.now()) {
  const back = usageLimitResetPhrase(limit.resetAt, now);
  return {
    title: `${workspaceName?.trim() || "你的工作区"}的 OpenWork Models 额度已用完`,
    reset: back ? `${limit.windowType ? windowNames[limit.windowType] : "额度"}将${back}重置` : null,
  };
}

export type UsageLimitKind = "free_auto" | "models_allowance";
export type UsageLimitActionId = "sign_in" | "get_models" | "add_team_provider" | "upgrade_plan" | "ask_admin" | "use_another_model";
export type UsageLimitAction = {
  id: UsageLimitActionId;
  label: string;
  emphasis: "primary" | "secondary" | "tertiary";
  lockedReason?: string;
};

export type UsageLimitViewer = {
  signedIn: boolean;
  canBuy: boolean;
  modelsOffered: boolean;
  planUpgrade?: boolean;
};

import { HIDE_OPENWORK_CLOUD } from "../settings/aihub-config";

const useAnotherModel: UsageLimitAction = { id: "use_another_model", label: "使用其他模型", emphasis: "tertiary" };

export function usageLimitActions(kind: UsageLimitKind, viewer: UsageLimitViewer): UsageLimitAction[] {
  if (HIDE_OPENWORK_CLOUD) {
    return [{ ...useAnotherModel, emphasis: "primary" }];
  }
  if (kind === "free_auto") {
    if (!viewer.signedIn) {
      return [
        { id: "sign_in", label: "登录以获取更多免费额度", emphasis: "primary" },
        ...(viewer.modelsOffered ? [{ id: "get_models", label: "获取 OpenWork Models", emphasis: "secondary" } satisfies UsageLimitAction] : []),
        useAnotherModel,
      ];
    }
    if (!viewer.modelsOffered) return [{ ...useAnotherModel, emphasis: "primary" }];
    return viewer.canBuy
      ? [{ id: "get_models", label: "获取 OpenWork Models", emphasis: "primary" }, useAnotherModel]
      : [{ id: "ask_admin", label: "向管理员申请 OpenWork Models", emphasis: "primary", lockedReason: "仅所有者和管理员可获取 OpenWork Models" }, useAnotherModel];
  }
  if (!viewer.canBuy) {
    return [{ id: "ask_admin", label: "向管理员申请更多额度", emphasis: "primary", lockedReason: "所有者和管理员可以添加团队模型提供方或升级套餐" }, useAnotherModel];
  }
  return [
    { id: "add_team_provider", label: "添加团队模型提供方", emphasis: "primary" },
    ...(viewer.planUpgrade ? [{ id: "upgrade_plan", label: "升级套餐", emphasis: "secondary" } satisfies UsageLimitAction] : []),
    useAnotherModel,
  ];
}
