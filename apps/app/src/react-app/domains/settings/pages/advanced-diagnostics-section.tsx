/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react";
import { ChevronRight, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { formatControlPlaneHost } from "../cloud/control-plane-url";
import type { OpenworkCloudMcpHealth } from "@/app/lib/openwork-server";
import { sanitizeCloudMcpHealthDiagnostic } from "@/app/lib/diagnostic-sanitizer";
import { RefreshButton, SettingsInset, SettingsNotice, SettingsStatusBadge } from "../settings-section";
import {
  LayoutSection,
  LayoutSectionHeader,
  LayoutSectionItem,
  LayoutSectionTitle,
} from "../settings-layout";
import { diagnosticsVersionLine, summarizeDiagnostics } from "./diagnostics-summary";

function DiagnosticRow(props: { label: string; value: string }) {
  return (
    <div className="grid gap-1 rounded-lg border border-gray-6 bg-gray-2/50 p-2 sm:grid-cols-[12rem_minmax(0,1fr)]">
      <div className="text-[11px] font-semibold text-gray-9">{props.label}</div>
      <div className="min-w-0 break-all font-mono text-[11px] text-gray-12">{props.value}</div>
    </div>
  );
}

function joinList(values: string[]): string {
  return values.length ? values.join(", ") : "无";
}

function formatMaybe(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined || value === "") return "未知";
  return String(value);
}

function formatMetadataRecord(value: Record<string, string | number | boolean | null> | null | undefined): string {
  if (!value || Object.keys(value).length === 0) return "无";
  return Object.entries(value).map(([key, nested]) => `${key}=${formatMaybe(nested)}`).join(", ");
}

function formatSupportedFeatures(features: OpenworkCloudMcpHealth["compatibility"]["supportedFeatures"]): string {
  return Object.entries(features).map(([key, enabled]) => `${key}:${enabled ? "是" : "否"}`).join(", ");
}

function formatPluginHashes(hashes: OpenworkCloudMcpHealth["compatibility"]["pluginFileHashes"]): string {
  if (hashes.length === 0) return "无";
  return hashes.map((hash) => `${hash.name}=${hash.sha256 ? hash.sha256.slice(0, 12) : `不可用${hash.error ? `（${hash.error}）` : ""}`}`).join(", ");
}

function formatMcpToolExposure(input: { checked: boolean; includesMcpTools: boolean | null; present: string[]; missing: string[]; limitation?: string }): string {
  if (!input.checked) return "未检查";
  const includes = input.includesMcpTools === null ? "未知" : input.includesMcpTools ? "是" : "否";
  return `包含 MCP 工具：${includes}；已存在 ${joinList(input.present)}；缺失 ${joinList(input.missing)}${input.limitation ? `；限制：${input.limitation}` : ""}`;
}

function formatCheckedAt(checkedAt: string): string | null {
  const date = new Date(checkedAt);
  if (Number.isNaN(date.getTime())) return null;
  return `检查于 ${date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function TechnicalDetails(props: { health: OpenworkCloudMcpHealth }) {
  const health = props.health;
  const projection = health.tools.providerProjection;
  const compatibility = health.compatibility;

  return (
    <details className="group">
      <summary className="flex w-fit cursor-pointer items-center gap-1 text-xs text-muted-foreground">
        <ChevronRight className="size-3 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        技术详情
      </summary>
      <div className="mt-3 grid gap-2">
        <DiagnosticRow label="当前工作区" value={`${health.workspace.id} (${health.workspace.directory ?? "无目录"})`} />
        <DiagnosticRow label="期望修订版本" value={health.desired.revision ?? "无"} />
        <DiagnosticRow label="已应用修订版本" value={health.delivery.appliedRevision ?? "无"} />
        <DiagnosticRow label="下发状态" value={`${health.delivery.state}${health.delivery.trigger ? ` / ${health.delivery.trigger}` : ""}`} />
        <DiagnosticRow label="引擎状态" value={health.engine.status} />
        {health.engineInspection?.checked ? (
          <DiagnosticRow
            label="引擎 MCP 服务器"
            value={(health.engineInspection.servers ?? []).length
              ? (health.engineInspection.servers ?? []).map((server) => `${server.name} ${server.status}${server.error ? ` (${server.error})` : ""}`).join("; ")
              : "无已跟踪项"}
          />
        ) : null}
        <DiagnosticRow label="提供商/模型" value={projection?.checked ? `${projection.provider ?? "未知"}/${projection.model ?? "未知"}；来源 ${projection.source ?? "未知"}；工具调用 ${formatMaybe(projection.toolCalling)}；已存在 ${joinList(projection.present)}；缺失 ${joinList(projection.missing)}${projection.limitation ? `；限制：${projection.limitation}` : ""}` : "未检查"} />
        <DiagnosticRow label="云端工具" value={`推导已存在 ${joinList(health.tools.present)}；缺失 ${joinList(health.tools.missing)}`} />
        <DiagnosticRow label="直接 tools/list" value={`已检查 ${health.tools.direct.checked ? "是" : "否"}；已存在 ${joinList(health.tools.direct.present)}；缺失 ${joinList(health.tools.direct.missing)}`} />
        {health.tools.direct.trace ? (
          <DiagnosticRow
            label="直接探测"
            value={`${health.tools.direct.trace.endpoint ?? "未知端点"} · ${health.tools.direct.trace.latencyMs} ms · ${health.tools.direct.trace.steps.map((step) => `${step.step} ${step.ok ? "成功" : "失败"}${step.httpStatus !== undefined ? ` (HTTP ${step.httpStatus})` : ""} ${Math.max(0, Math.round(step.latencyMs))}ms`).join(" → ") || "无步骤"}`}
          />
        ) : null}
        {health.firstFailure ? (
          <DiagnosticRow
            label="首个失败项"
            value={`${health.firstFailure.code}（阶段 ${health.firstFailure.stage}；${health.firstFailure.retryable ? "可重试" : "不可重试"}）：${health.firstFailure.message}`}
          />
        ) : null}
        <DiagnosticRow label="插件金丝雀" value={`已存在 ${joinList(health.pluginCanaries.present)}；缺失 ${joinList(health.pluginCanaries.missing)}`} />
        <DiagnosticRow label="安全能力" value={`schema v${health.schemaVersion}；Connect 目录 ${health.connectCatalogEnabled ? "已启用" : "已禁用"}`} />
        {compatibility ? (
          <>
            <DiagnosticRow label="OpenWork 版本" value={`server ${formatMaybe(compatibility.openwork.serverVersion)}；app ${formatMetadataRecord(compatibility.openwork.app)}`} />
            <DiagnosticRow label="OpenCode 兼容性" value={`期望 ${formatMaybe(compatibility.opencode.expectedVersion)}；实际 ${formatMaybe(compatibility.opencode.actualVersion)}；探测 ${compatibility.opencode.probe}`} />
            <DiagnosticRow label="特性探测" value={formatSupportedFeatures(compatibility.supportedFeatures)} />
            <DiagnosticRow label="实验性工具 ID" value={formatMcpToolExposure(compatibility.experimentalToolIds)} />
            <DiagnosticRow label="实验性提供商工具" value={formatMcpToolExposure(compatibility.experimentalProviderTools)} />
            <DiagnosticRow label="插件哈希" value={formatPluginHashes(compatibility.pluginFileHashes)} />
          </>
        ) : null}
        <DiagnosticRow label="实时验证时间" value={health.checkedAt} />
        <details className="rounded-lg bg-gray-3 p-2">
          <summary className="cursor-pointer text-[11px] font-medium text-gray-11">显示脱敏后的健康检查 JSON</summary>
          <pre className="mt-2 max-h-72 overflow-auto font-mono text-[11px] text-gray-11">
            {JSON.stringify(sanitizeCloudMcpHealthDiagnostic(health), null, 2)}
          </pre>
        </details>
      </div>
    </details>
  );
}

export interface AdvancedDiagnosticsSectionProps {
  controlPlaneUrl?: string;
  appVersion: string | null;
  signedIn: boolean;
  orgSelected: boolean;
  cloudMcpHealth: OpenworkCloudMcpHealth | null;
  canCheck: boolean;
  onRefresh: () => Promise<OpenworkCloudMcpHealth | null>;
  onCopyReport: () => Promise<void>;
}

export function AdvancedDiagnosticsSection(props: AdvancedDiagnosticsSectionProps) {
  const [checking, setChecking] = useState(false);
  const [copying, setCopying] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const autoChecked = useRef(false);

  const check = async () => {
    setChecking(true);
    setCheckError(null);
    try {
      await props.onRefresh();
    } catch (error) {
      setCheckError(error instanceof Error ? error.message : "无法运行检查。");
    } finally {
      setChecking(false);
    }
  };

  const copy = async () => {
    setCopying(true);
    try {
      await props.onCopyReport();
    } finally {
      setCopying(false);
    }
  };

  useEffect(() => {
    if (autoChecked.current || props.cloudMcpHealth || !props.canCheck || !props.signedIn || !props.orgSelected) return;
    autoChecked.current = true;
    void check();
  }, [props.cloudMcpHealth, props.canCheck, props.signedIn, props.orgSelected]);

  const summary = summarizeDiagnostics({
    checking,
    canCheck: props.canCheck,
    signedIn: props.signedIn,
    orgSelected: props.orgSelected,
    health: props.cloudMcpHealth,
  });
  const facts = [
    props.controlPlaneUrl ? t("den.server_summary", { host: formatControlPlaneHost(props.controlPlaneUrl) }) : null,
    diagnosticsVersionLine({ appVersion: props.appVersion, health: props.cloudMcpHealth }),
    props.cloudMcpHealth ? formatCheckedAt(props.cloudMcpHealth.checkedAt) : null,
  ].filter((fact): fact is string => Boolean(fact));

  return (
    <LayoutSection id="advanced-agent-access">
      <LayoutSectionHeader>
        <LayoutSectionTitle>诊断</LayoutSectionTitle>
      </LayoutSectionHeader>

      <LayoutSectionItem>
        <SettingsInset className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1" data-testid="diagnostics-summary">
            <SettingsStatusBadge
              className="min-h-0 px-0 text-sm text-foreground"
              tone={summary.tone}
              label={summary.label}
            />
            <div className="text-sm text-muted-foreground">{summary.detail}</div>
            {facts.length > 0 ? (
              <div className="text-xs text-muted-foreground" data-testid="diagnostics-versions">
                {facts.join(" — ")}
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <RefreshButton busy={checking} disabled={checking || !props.canCheck} onRefresh={check}>
              重新检查
            </RefreshButton>
            <Button
              type="button"
              size="sm"
              title="复制发送给 OpenWork 支持团队的报告。密码和 Token 会被自动移除。"
              onClick={() => void copy()}
              disabled={copying}
            >
              <Copy size={14} />
              复制报告
            </Button>
          </div>
        </SettingsInset>

        {checkError ? <SettingsNotice tone="error">{checkError}</SettingsNotice> : null}
        {props.cloudMcpHealth ? <TechnicalDetails health={props.cloudMcpHealth} /> : null}
      </LayoutSectionItem>
    </LayoutSection>
  );
}
