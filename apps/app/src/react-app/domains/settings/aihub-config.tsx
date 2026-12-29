/** @jsxImportSource react */
import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Trash2,
  XCircle,
} from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { OpenworkServerClient } from "@/app/lib/openwork-server";

/**
 * 统一开关：隐藏 OpenWork 官方 Cloud / Den 登录与托管模型推广入口，
 * 保留底层未登录上下文以维持零风险兼容，随时可改回 false 恢复。
 */
export const HIDE_OPENWORK_CLOUD = true;

export type AihubProtocol = "anthropic" | "openai";

export type AihubModelEntry = {
  id: string;
  name: string;
};

export type StoredAihubMeta = {
  configured: boolean;
  baseUrl: string;
  protocol: AihubProtocol;
  keyHint: string;
  models: AihubModelEntry[];
  syncedAt: number | null;
};

export const AIHUB_PROVIDER_CONFIG = {
  providerId: "aihub",
  name: "AIHub Token Plan",
  portalUrl: "https://aihub.glmszq.com/",
  defaultBaseUrl: "https://gpuhub-api.glmszq.com",
  defaultProtocol: "anthropic" as AihubProtocol,
};

const PROTOCOL_OPTIONS = [
  { value: "anthropic" as AihubProtocol, label: "Anthropic Messages（原生）" },
  { value: "openai" as AihubProtocol, label: "OpenAI 兼容格式" },
] as const;

const AIHUB_META_STORAGE_KEY = "openwork.aihub.meta.v1";
export const AIHUB_META_CHANGED_EVENT = "openwork:aihub-meta-changed";

const DEFAULT_AIHUB_META: StoredAihubMeta = {
  configured: false,
  baseUrl: AIHUB_PROVIDER_CONFIG.defaultBaseUrl,
  protocol: AIHUB_PROVIDER_CONFIG.defaultProtocol,
  keyHint: "",
  models: [],
  syncedAt: null,
};

export function normalizeAihubRootUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return AIHUB_PROVIDER_CONFIG.defaultBaseUrl;
  return trimmed.replace(/\/v1$/i, "");
}

export function toAihubApiBaseUrl(raw: string): string {
  const root = normalizeAihubRootUrl(raw);
  return `${root}/v1`;
}

export function maskAihubKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}****`;
  return `${trimmed.slice(0, 6)}…${trimmed.slice(-4)}`;
}

export function readStoredAihubMeta(): StoredAihubMeta {
  if (typeof window === "undefined") return DEFAULT_AIHUB_META;
  try {
    const raw = window.localStorage.getItem(AIHUB_META_STORAGE_KEY);
    if (!raw) return DEFAULT_AIHUB_META;
    const parsed = JSON.parse(raw) as Partial<StoredAihubMeta>;
    const models = Array.isArray(parsed.models)
      ? parsed.models
        .filter((item): item is AihubModelEntry => (
          typeof item === "object"
          && item !== null
          && typeof item.id === "string"
          && item.id.trim().length > 0
        ))
        .map((item) => ({
          id: item.id.trim(),
          name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : item.id.trim(),
        }))
      : [];
    return {
      configured: Boolean(parsed.configured),
      baseUrl: typeof parsed.baseUrl === "string" && parsed.baseUrl.trim()
        ? normalizeAihubRootUrl(parsed.baseUrl)
        : AIHUB_PROVIDER_CONFIG.defaultBaseUrl,
      protocol: parsed.protocol === "openai" ? "openai" : "anthropic",
      keyHint: typeof parsed.keyHint === "string" ? parsed.keyHint : "",
      models,
      syncedAt: typeof parsed.syncedAt === "number" ? parsed.syncedAt : null,
    };
  } catch {
    return DEFAULT_AIHUB_META;
  }
}

export function writeStoredAihubMeta(meta: StoredAihubMeta): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AIHUB_META_STORAGE_KEY, JSON.stringify(meta));
    window.dispatchEvent(new CustomEvent(AIHUB_META_CHANGED_EVENT));
  } catch {
  }
}

export function useAihubMeta(): StoredAihubMeta {
  const [meta, setMeta] = useState<StoredAihubMeta>(() => readStoredAihubMeta());
  useEffect(() => {
    const refresh = () => setMeta(readStoredAihubMeta());
    window.addEventListener(AIHUB_META_CHANGED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(AIHUB_META_CHANGED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  return meta;
}

export function buildAihubProviderPatch(input: {
  baseUrl: string;
  apiKey: string;
  protocol: AihubProtocol;
  models: AihubModelEntry[];
}) {
  const trimmedKey = input.apiKey.trim();
  const apiBaseUrl = toAihubApiBaseUrl(input.baseUrl);
  const npm = input.protocol === "anthropic" ? "@ai-sdk/anthropic" : "@ai-sdk/openai-compatible";
  const models = Object.fromEntries(
    input.models
      .map((model) => ({ id: model.id.trim(), name: model.name.trim() || model.id.trim() }))
      .filter((model) => model.id.length > 0)
      .map((model) => [
        model.id,
        {
          name: model.name,
          attachment: true,
          modalities: {
            input: ["text", "image"],
            output: ["text"],
          },
        },
      ]),
  );

  return {
    opencode: {
      provider: {
        [AIHUB_PROVIDER_CONFIG.providerId]: {
          npm,
          name: AIHUB_PROVIDER_CONFIG.name,
          options: {
            baseURL: apiBaseUrl,
            apiKey: trimmedKey,
            ...(input.protocol === "anthropic"
              ? { headers: { Authorization: `Bearer ${trimmedKey}` } }
              : {}),
          },
          models,
        },
      },
    },
  };
}

export type AihubConfigProps = {
  client: OpenworkServerClient | null;
  busy: boolean;
  status: string | null;
  error: string | null;
  currentDefaultModel: { providerID: string; modelID: string } | null;
  onApplyPatch: (
    patch: Parameters<OpenworkServerClient["patchConfig"]>[1],
    done: { status: string; defaultModel?: { providerID: string; modelID: string } },
  ) => Promise<void>;
  onSetDefaultModel: (model: { providerID: string; modelID: string }) => void;
  onOpenPortal: (url: string) => void;
};

export function AihubConfig({
  client,
  busy,
  status,
  error,
  currentDefaultModel,
  onApplyPatch,
  onSetDefaultModel,
  onOpenPortal,
}: AihubConfigProps) {
  const storedMeta = useAihubMeta();
  const [baseUrl, setBaseUrl] = useState(storedMeta.baseUrl);
  const [protocol, setProtocol] = useState<AihubProtocol>(storedMeta.protocol);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [setFirstAsDefault, setSetFirstAsDefault] = useState(!storedMeta.configured);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<string | null>(null);

  const working = busy || submitting;
  const activeError = localError || error;
  const activeStatus = localStatus || status;

  const handleConnectAndSync = async () => {
    setLocalError(null);
    setLocalStatus(null);
    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      setLocalError("请先粘贴你的 AIHub API Key / Token。");
      return;
    }
    if (!client) {
      setLocalError("当前工作区尚未连接到本地 OpenWork 服务，请稍后重试。");
      return;
    }

    const normalizedRoot = normalizeAihubRootUrl(baseUrl);
    setSubmitting(true);
    try {
      const response = await client.fetchAihubModels({
        baseUrl: normalizedRoot,
        apiKey: trimmedKey,
      });
      const models = response.models ?? [];
      if (models.length === 0) {
        setLocalError("密钥校验通过，但未从 /v1/models 拉取到可用模型，请检查套餐权限或服务端配置。");
        return;
      }

      const patch = buildAihubProviderPatch({
        baseUrl: normalizedRoot,
        apiKey: trimmedKey,
        protocol,
        models,
      });

      const firstModel = models[0];
      const shouldSetDefault = setFirstAsDefault || !currentDefaultModel;
      await onApplyPatch(patch, {
        status: `AIHub 已连接，成功同步 ${models.length} 个模型。`,
        ...(shouldSetDefault && firstModel
          ? { defaultModel: { providerID: AIHUB_PROVIDER_CONFIG.providerId, modelID: firstModel.id } }
          : {}),
      });

      writeStoredAihubMeta({
        configured: true,
        baseUrl: normalizedRoot,
        protocol,
        keyHint: maskAihubKey(trimmedKey),
        models,
        syncedAt: Date.now(),
      });
      setBaseUrl(normalizedRoot);
      setApiKey("");
      setLocalStatus(`已连接 ${normalizedRoot}，成功同步 ${models.length} 个模型。`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDisconnect = async () => {
    setLocalError(null);
    setLocalStatus(null);
    setSubmitting(true);
    try {
      await onApplyPatch(
        { opencode: { provider: { [AIHUB_PROVIDER_CONFIG.providerId]: null } } },
        { status: "已清除 AIHub 渠道配置。" },
      );
      writeStoredAihubMeta({
        ...DEFAULT_AIHUB_META,
        baseUrl: normalizeAihubRootUrl(baseUrl),
        protocol,
      });
      setApiKey("");
      setLocalStatus("已清除 AIHub 密钥和模型配置。");
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const syncedTimeLabel = storedMeta.syncedAt
    ? new Date(storedMeta.syncedAt).toLocaleString("zh-CN", { hour12: false })
    : null;

  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <Card variant="outline" size="sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-4 shrink-0 text-primary" />
            <span>{AIHUB_PROVIDER_CONFIG.name}</span>
          </CardTitle>
          <CardDescription>
            已默认预置公司 AIHub 网关地址，输入你的个人 API Key 即可自动拉取可用模型并接入对话引擎。
          </CardDescription>
          <CardAction>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => onOpenPortal(AIHUB_PROVIDER_CONFIG.portalUrl)}
            >
              前往 AIHub 获取密钥
              <ExternalLink className="size-3.5" />
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/40 px-3.5 py-2.5 text-sm">
            <div className="flex items-center gap-2">
              {storedMeta.configured ? (
                <>
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                  <span className="font-medium text-foreground">
                    已连接（{storedMeta.models.length} 个模型）
                  </span>
                  {storedMeta.keyHint ? (
                    <span className="rounded bg-background px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                      {storedMeta.keyHint}
                    </span>
                  ) : null}
                </>
              ) : (
                <>
                  <XCircle className="size-4 shrink-0 text-muted-foreground" />
                  <span className="text-muted-foreground">尚未配置密钥</span>
                </>
              )}
            </div>
            {syncedTimeLabel ? (
              <span className="text-xs text-muted-foreground">上次同步：{syncedTimeLabel}</span>
            ) : null}
          </div>

          <FieldGroup className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="aihub-api-key">API Key / Token</FieldLabel>
              <FieldContent>
                <div className="flex items-center gap-2">
                  <Input
                    id="aihub-api-key"
                    type={showKey ? "text" : "password"}
                    className="flex-1"
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                    placeholder={
                      storedMeta.configured
                        ? "重新输入新的 API Key 以更新或重新同步模型…"
                        : "粘贴从 aihub.glmszq.com 复制的 API Key / Token"
                    }
                    disabled={working}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !working && apiKey.trim()) {
                        void handleConnectAndSync();
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    onClick={() => setShowKey((prev) => !prev)}
                    aria-label={showKey ? "隐藏密钥" : "显示密钥"}
                    disabled={working}
                  >
                    {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </Button>
                </div>
                <FieldDescription>
                  密钥仅保存在本机 OpenCode 配置中，认证方式默认兼容 <code className="font-mono text-xs">ANTHROPIC_AUTH_TOKEN</code>（Bearer）与 <code className="font-mono text-xs">x-api-key</code>。
                </FieldDescription>
              </FieldContent>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="aihub-base-url">请求地址</FieldLabel>
                <FieldContent>
                  <Input
                    id="aihub-base-url"
                    type="url"
                    value={baseUrl}
                    onChange={(event) => setBaseUrl(event.target.value)}
                    placeholder={AIHUB_PROVIDER_CONFIG.defaultBaseUrl}
                    disabled={working}
                  />
                  <FieldDescription>
                    兼容 Claude API 的服务端点地址，不要以斜杠结尾。
                  </FieldDescription>
                </FieldContent>
              </Field>

              <Field>
                <FieldLabel htmlFor="aihub-protocol">API 格式</FieldLabel>
                <FieldContent>
                  <Select
                    value={protocol}
                    items={PROTOCOL_OPTIONS}
                    onValueChange={(value) => {
                      if (value === "anthropic" || value === "openai") setProtocol(value);
                    }}
                    disabled={working}
                  >
                    <SelectTrigger id="aihub-protocol" className="w-full">
                      <SelectValue placeholder="选择 API 格式" />
                    </SelectTrigger>
                    <SelectContent>
                      {PROTOCOL_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>
                    公司 Token Plan 默认为 Anthropic Messages 原生格式。
                  </FieldDescription>
                </FieldContent>
              </Field>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <Checkbox
                checked={setFirstAsDefault}
                onCheckedChange={(checked) => setSetFirstAsDefault(checked === true)}
                disabled={working}
              />
              <span>同步后自动将首个模型设为工作区默认模型</span>
            </label>
          </FieldGroup>

          {activeError ? (
            <Alert variant="destructive">
              <AlertDescription>{activeError}</AlertDescription>
            </Alert>
          ) : null}

          {activeStatus && !activeError ? (
            <Alert>
              <AlertDescription>{activeStatus}</AlertDescription>
            </Alert>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              disabled={working || !apiKey.trim()}
              onClick={() => void handleConnectAndSync()}
            >
              {working ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              {storedMeta.configured ? "更新密钥并同步模型" : "保存密钥并同步模型"}
            </Button>

            {storedMeta.configured ? (
              <Button
                type="button"
                variant="outline"
                disabled={working}
                onClick={() => void handleDisconnect()}
              >
                <Trash2 className="size-4" />
                清除配置
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {storedMeta.models.length > 0 ? (
        <Card variant="outline" size="sm">
          <CardHeader>
            <CardTitle>已同步的模型（{storedMeta.models.length}）</CardTitle>
            <CardDescription>
              以下模型已自动写入引擎并同步至对话界面的模型选择器，可点击设为默认模型。
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col divide-y">
            {storedMeta.models.map((model) => {
              const isDefault =
                currentDefaultModel?.providerID === AIHUB_PROVIDER_CONFIG.providerId
                && currentDefaultModel?.modelID === model.id;
              return (
                <div
                  key={model.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-foreground">{model.name}</div>
                    {model.name !== model.id ? (
                      <div className="truncate font-mono text-xs text-muted-foreground">{model.id}</div>
                    ) : null}
                  </div>
                  {isDefault ? (
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                      当前默认
                    </span>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onSetDefaultModel({
                        providerID: AIHUB_PROVIDER_CONFIG.providerId,
                        modelID: model.id,
                      })}
                    >
                      设为默认模型
                    </Button>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
