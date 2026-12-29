import { sanitizeCloudMcpHealthDiagnostic } from "../../../app/lib/diagnostic-sanitizer";
import type {
  OpenworkCloudMcpEngineRefresh,
  OpenworkCloudMcpHealth,
  OpenworkCloudMcpProbeTrace,
} from "../../../app/lib/openwork-server";

export type CloudMcpAdvancedRow = {
  label: string;
  value: string;
  tone?: "error" | "muted";
};

const MAX_INLINE_ERROR_LENGTH = 400;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function compactText(value: string): string {
  const collapsed = value.replace(/\s+/g, " ").trim();
  if (collapsed.length <= MAX_INLINE_ERROR_LENGTH) return collapsed;
  return `${collapsed.slice(0, MAX_INLINE_ERROR_LENGTH)}…`;
}

export function describeCloudMcpErrorDetail(error: unknown): string | null {
  if (error === undefined || error === null) return null;
  if (typeof error === "string") return compactText(error) || null;
  if (typeof error === "number" || typeof error === "boolean") return String(error);
  try {
    return compactText(JSON.stringify(error));
  } catch {
    return compactText(String(error));
  }
}

export function cloudMcpEngineErrorText(health: OpenworkCloudMcpHealth | null): string | null {
  return describeCloudMcpErrorDetail(health?.engine.error);
}

function transportCauseText(details: unknown): string | null {
  if (!isRecord(details)) return null;
  const transport = details.transport;
  if (!isRecord(transport)) return null;
  const parts: string[] = [];
  if (typeof transport.message === "string") parts.push(transport.message);
  if (typeof transport.code === "string") parts.push(`错误码 ${transport.code}`);
  const causes = Array.isArray(transport.causes) ? transport.causes : [];
  for (const cause of causes) {
    if (!isRecord(cause)) continue;
    const causeParts = [
      typeof cause.message === "string" ? cause.message : null,
      typeof cause.code === "string" ? `错误码 ${cause.code}` : null,
      typeof cause.syscall === "string" ? `系统调用 ${cause.syscall}` : null,
    ].filter((item): item is string => Boolean(item));
    if (causeParts.length) parts.push(`原因：${causeParts.join(" · ")}`);
  }
  return parts.length ? compactText(parts.join(" — ")) : null;
}

function formatEpoch(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "从未";
  try {
    return new Date(value).toISOString();
  } catch {
    return "无效时间";
  }
}

function shortRevision(revision: string | null | undefined): string {
  const trimmed = revision?.trim() ?? "";
  if (!trimmed) return "无";
  return trimmed.length > 12 ? trimmed.slice(0, 12) : trimmed;
}

export function cloudMcpProbeTraceLines(trace: OpenworkCloudMcpProbeTrace | null | undefined): string[] {
  if (!trace) return [];
  return trace.steps.map((step) => {
    const parts = [
      step.step,
      step.ok ? "成功" : "失败",
      ...(step.httpStatus !== undefined ? [`HTTP ${step.httpStatus}`] : []),
      `${Math.max(0, Math.round(step.latencyMs))} 毫秒`,
    ];
    const errorText = describeCloudMcpErrorDetail(step.error);
    return `${parts.join(" · ")}${errorText ? ` — ${errorText}` : ""}`;
  });
}

export function cloudMcpEngineRefreshLines(refresh: OpenworkCloudMcpEngineRefresh | null | undefined): string[] {
  if (!refresh) return [];
  const lines = refresh.steps.map((step) => {
    const label = step.step === "engine_disconnect" ? "断开引擎连接" : step.step === "reapply" ? "重新注册并验证" : step.step;
    const detailText = describeCloudMcpErrorDetail(step.detail);
    return `${label} · ${step.ok ? "成功" : "失败"} · ${Math.max(0, Math.round(step.latencyMs))} 毫秒${detailText ? ` — ${detailText}` : ""}`;
  });
  if (!refresh.performed) {
    lines.unshift(`未执行${refresh.reason ? `（${refresh.reason}）` : ""}`);
  }
  return lines;
}

export function cloudMcpAdvancedRows(health: OpenworkCloudMcpHealth | null): CloudMcpAdvancedRow[] {
  if (!health) return [];
  const rows: CloudMcpAdvancedRow[] = [];
  const failure = health.firstFailure;
  rows.push({ label: "阶段", value: String(health.phase) });
  if (failure) {
    rows.push({
      label: "失败",
      value: `${failure.code} · 阶段 ${failure.stage} · ${failure.retryable ? "可重试" : "不可重试"}`,
      tone: "error",
    });
    rows.push({ label: "失败信息", value: compactText(failure.message), tone: "error" });
    const failureDetail = describeCloudMcpErrorDetail(failure.details);
    if (failureDetail) rows.push({ label: "失败详情", value: failureDetail, tone: "muted" });
    if (failure.requestId) rows.push({ label: "请求 ID", value: failure.requestId });
    if (failure.referenceId) rows.push({ label: "参考 ID", value: failure.referenceId });
  }
  const engineError = cloudMcpEngineErrorText(health);
  rows.push({
    label: "引擎 MCP 状态",
    value: engineError ? `${health.engine.status} — ${engineError}` : String(health.engine.status),
    ...(health.engine.status === "connected" ? {} : { tone: "error" as const }),
  });
  const inspection = health.engineInspection;
  if (inspection?.checked) {
    if (inspection.cloudPresent === false) {
      rows.push({
        label: "引擎注册",
        value: "openwork-cloud 未在引擎中注册（引擎重启后动态注册项会丢失）— 请使用“刷新引擎连接”",
        tone: "error",
      });
    }
    const servers = inspection.servers ?? [];
    const summary = servers
      .map((server) => `${server.name} ${server.status}${server.error ? ` — ${compactText(server.error)}` : ""}`)
      .join("; ");
    rows.push({
      label: "引擎 MCP 服务器",
      value: servers.length ? compactText(`已跟踪 ${inspection.serverCount ?? servers.length} 个：${summary}`) : "无已跟踪项",
      ...(servers.some((server) => server.status !== "connected") ? {} : { tone: "muted" as const }),
    });
  }
  rows.push({
    label: "分发状态",
    value: `${health.delivery.state} · 目标版本 ${shortRevision(health.delivery.desiredRevision)} · 已应用版本 ${shortRevision(health.delivery.appliedRevision)} · 上次尝试 ${formatEpoch(health.delivery.lastAttemptAt)}${health.delivery.trigger ? ` · 触发源 ${health.delivery.trigger}` : ""}`,
  });
  const direct = health.tools.direct;
  if (direct.checked || direct.trace) {
    const probeFailure = direct.failure ?? null;
    const cause = transportCauseText(probeFailure?.details);
    const summary = direct.checked
      ? direct.missing.length === 0 && direct.present.length > 0
        ? `成功 · 工具 ${direct.present.join(", ")}`
        : probeFailure
          ? compactText(`${probeFailure.code} — ${probeFailure.message}`)
          : `缺少 ${direct.missing.join(", ") || "无"}`
      : probeFailure
        ? compactText(`${probeFailure.code} — ${probeFailure.message}`)
        : "未检查";
    rows.push({
      label: "直接端点检查",
      value: summary,
      ...(direct.checked && direct.missing.length === 0 && direct.present.length > 0 ? {} : { tone: "error" as const }),
    });
    if (cause) rows.push({ label: "探测传输原因", value: cause, tone: "error" });
    if (direct.trace?.endpoint) rows.push({ label: "端点", value: direct.trace.endpoint, tone: "muted" });
    if (direct.trace?.serverInfo?.name) {
      rows.push({
        label: "端点服务器",
        value: `${direct.trace.serverInfo.name}${direct.trace.serverInfo.version ? ` ${direct.trace.serverInfo.version}` : ""}${direct.trace.protocolVersion ? ` · 协议 ${direct.trace.protocolVersion}` : ""}`,
        tone: "muted",
      });
    }
  } else {
    rows.push({ label: "直接端点检查", value: "未运行 — 请使用“立即测试”在引擎外验证端点", tone: "muted" });
  }
  const token = health.desired.token;
  const expiresAt = token.metadata.expiresAt;
  rows.push({
    label: "云端 Token",
    value: token.present
      ? `已存在${typeof expiresAt === "string" || typeof expiresAt === "number" ? ` · 过期时间 ${expiresAt}` : ""}`
      : "缺失",
    ...(token.present ? {} : { tone: "error" as const }),
  });
  const org = health.desired.org;
  if (org && (org.id || org.slug || org.name)) {
    rows.push({ label: "组织", value: [org.name, org.slug, org.id].filter(Boolean).join(" · "), tone: "muted" });
  }
  const compatibility = health.compatibility;
  rows.push({
    label: "版本",
    value: `应用 ${describeCloudMcpErrorDetail(compatibility.openwork.app?.version) ?? "未知"} · 服务器 ${compatibility.openwork.serverVersion ?? "未知"} · 引擎 ${compatibility.opencode.actualVersion ?? "未知"}${compatibility.opencode.expectedVersion ? `（预期 ${compatibility.opencode.expectedVersion}）` : ""}`,
    tone: "muted",
  });
  rows.push({
    label: "检查时间",
    value: `${health.checkedAt}${typeof health.durationMs === "number" ? ` · 耗时 ${Math.max(0, Math.round(health.durationMs))} 毫秒` : ""}`,
    tone: "muted",
  });
  return rows;
}

export function buildCloudMcpSupportBundle(input: {
  health: OpenworkCloudMcpHealth | null;
  refresh?: OpenworkCloudMcpEngineRefresh | null;
  context?: {
    workspaceId?: string | null;
    orgId?: string | null;
    denBaseUrl?: string | null;
    serverBaseUrl?: string | null;
  };
  capturedAt?: string;
}): string {
  const bundle = {
    kind: "openwork-cloud-mcp-diagnostic",
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    context: {
      workspaceId: input.context?.workspaceId ?? null,
      orgId: input.context?.orgId ?? null,
      denBaseUrl: input.context?.denBaseUrl ?? null,
      serverBaseUrl: input.context?.serverBaseUrl ?? null,
    },
    ...(input.refresh ? { engineRefresh: input.refresh } : {}),
    health: input.health ? sanitizeCloudMcpHealthDiagnostic(input.health) : null,
  };
  return JSON.stringify(bundle, null, 2);
}
