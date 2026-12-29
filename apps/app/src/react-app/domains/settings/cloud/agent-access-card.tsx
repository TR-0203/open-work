/** @jsxImportSource react */
import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronRight } from "lucide-react";

import { mintCloudControlMcpToken, readDenSettings } from "@/app/lib/den";
import { openDesktopUrl } from "@/app/lib/desktop";
import type {
  OpenworkCloudMcpEngineRefresh,
  OpenworkCloudMcpHealth,
  OpenworkCloudMcpProviderModelContext,
  OpenworkConnectState,
  OpenworkServerClient,
} from "@/app/lib/openwork-server";
import { Button } from "@/components/ui/button";
import {
  SettingsInset,
  SettingsNotice,
  SettingsStatusBadge,
} from "@/react-app/domains/settings/settings-section";
import { useCloudSession } from "@/react-app/domains/settings/cloud/cloud-session-provider";
import {
  OPENWORK_CLOUD_EXPECTED_TOOLS,
  clearCloudMcpDisabledIntent,
  cloudMcpDisplaySummary,
  runOpenworkCloudMcpEngineRefresh,
  runOpenworkCloudMcpReconciler,
  type CloudMcpOperationContext,
} from "@/react-app/domains/connections/cloud-mcp-reconciler";
import {
  buildCloudMcpSupportBundle,
  cloudMcpAdvancedRows,
  cloudMcpEngineRefreshLines,
  cloudMcpProbeTraceLines,
} from "@/react-app/domains/connections/cloud-mcp-diagnostics";
import { readCloudMcpUserState } from "@/react-app/domains/connections/cloud-mcp-user-state";
import { resolveOpenWorkConnectStateSummary } from "@/react-app/domains/connections/openwork-connect-status";
import { t } from "@/i18n";

const CLOUD_MCP_REFRESH_MARGIN_MS = 24 * 60 * 60 * 1000;

function denManageConnectionsUrl() {
  return new URL("/dashboard/mcp-connections", readDenSettings().baseUrl).toString();
}

function ManageInDenButton() {
  return (
    <Button
      variant="outline"
      size="sm"
      className="w-fit"
      onClick={() => void openDesktopUrl(denManageConnectionsUrl())}
    >
      {t("connect.manage_in_den_web")}
      <ArrowUpRight size={13} />
    </Button>
  );
}

function buildCloudMcpContext(input: {
  client: OpenworkServerClient | null;
  workspaceId: string | null;
  currentModel: OpenworkCloudMcpProviderModelContext | null;
}): CloudMcpOperationContext | null {
  const workspaceId = input.workspaceId?.trim() ?? "";
  const serverBaseUrl = input.client?.baseUrl.trim() ?? "";
  const settings = readDenSettings();
  const orgId = settings.activeOrgId?.trim() ?? "";
  if (!workspaceId || !serverBaseUrl || !orgId) return null;
  return {
    denBaseUrl: settings.baseUrl,
    serverBaseUrl,
    orgId,
    workspaceId,
    denAuthToken: settings.authToken ?? null,
    orgSlug: settings.activeOrgSlug,
    orgName: settings.activeOrgName,
    providerModel: input.currentModel ?? undefined,
  };
}

function missingCloudMcpContextMessage(input: {
  client: OpenworkServerClient | null;
  workspaceId: string | null;
}): string {
  if (!input.workspaceId?.trim()) return "运行 Agent 访问诊断前请先选择一个工作区。";
  if (!input.client?.baseUrl.trim()) return "运行 Agent 访问诊断前请先连接到工作区服务器。";
  if (!readDenSettings().activeOrgId?.trim()) return "运行 Agent 访问诊断前请先选择一个组织。";
  return "当前工作区无法使用 Agent 访问诊断。";
}

export function readyCloudMcpToolIds(health: OpenworkCloudMcpHealth | null): string[] {
  if (!health?.usable) return [];
  return health.tools.present.filter((tool) => OPENWORK_CLOUD_EXPECTED_TOOLS.some((expected) => expected === tool));
}

export function AgentAccessCard(props: {
  client: OpenworkServerClient | null;
  workspaceId: string | null;
  currentModel: OpenworkCloudMcpProviderModelContext | null;
  onHealthChange?: (health: OpenworkCloudMcpHealth | null) => void;
}) {
  const cloudSession = useCloudSession();
  const [health, setHealth] = useState<OpenworkCloudMcpHealth | null>(null);
  const [connectState, setConnectState] = useState<OpenworkConnectState | null>(null);
  const [busy, setBusy] = useState<"test" | "repair" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [lastEngineRefresh, setLastEngineRefresh] = useState<OpenworkCloudMcpEngineRefresh | null>(null);
  const context = buildCloudMcpContext(props);
  const userState = context ? readCloudMcpUserState(context) : null;
  const signedIn = cloudSession.isSignedIn && Boolean(cloudSession.authToken.trim());
  const orgSelected = Boolean(readDenSettings().activeOrgId?.trim());
  const missingContextSummary = signedIn && busy === null && !context
    ? !props.workspaceId?.trim()
      ? {
          status: "not_checked" as const,
          statusLabel: "未检查",
          tone: "neutral" as const,
          stageLabel: "请选择工作区",
          recommendedAction: "选择 Agent 应使用的工作区。",
        }
      : !props.client?.baseUrl.trim()
        ? {
            status: "not_checked" as const,
            statusLabel: "未检查",
            tone: "neutral" as const,
            stageLabel: "请连接工作区服务器",
            recommendedAction: "恢复工作区服务器连接。",
          }
        : !orgSelected
          ? {
              status: "degraded" as const,
              statusLabel: "服务降级",
              tone: "error" as const,
              stageLabel: "请选择组织",
              recommendedAction: "选择 Agent 应使用的组织。",
            }
          : null
    : null;
  const connectStateSummary = connectState && (connectState.status !== "available" || !connectState.connectEnabled)
    ? resolveOpenWorkConnectStateSummary(connectState.status, connectState.connectEnabled)
    : null;
  const summary = missingContextSummary ?? connectStateSummary ?? cloudMcpDisplaySummary({
      signedIn,
      orgSelected,
      connecting: busy !== null,
      userState,
      health,
    });

  const updateHealth = (next: OpenworkCloudMcpHealth | null) => {
    setHealth(next);
    props.onHealthChange?.(next);
  };

  const testNow = async () => {
    if (!props.client || !context) {
      setError(missingCloudMcpContextMessage(props));
      return;
    }
    setBusy("test");
    setError(null);
    try {
      const result = await runOpenworkCloudMcpReconciler({
        mode: "health",
        client: props.client,
        context: { ...context, trigger: "desktop-connect-test" },
        mintToken: mintCloudControlMcpToken,
        refreshMarginMs: CLOUD_MCP_REFRESH_MARGIN_MS,
        probe: true,
      });
      updateHealth(result.health);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "无法测试 Agent 访问权限。");
    } finally {
      setBusy(null);
    }
  };

  const refreshEngineConnection = async () => {
    if (!props.client || !context) {
      setError(missingCloudMcpContextMessage(props));
      return;
    }
    setBusy("refresh");
    setError(null);
    try {
      const result = await runOpenworkCloudMcpEngineRefresh({
        client: props.client,
        context: { ...context, trigger: "desktop-connect-engine-refresh" },
      });
      setLastEngineRefresh(result.refresh);
      if (result.health) updateHealth(result.health);
      if (result.status === "skipped") {
        setError(
          result.skippedReason === "unsupported"
            ? "此 OpenWork 服务器尚不支持刷新引擎连接。请更新 OpenWork 后重试。"
            : "刷新引擎连接前请先选择一个工作区。",
        );
      }
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "无法刷新引擎连接。");
    } finally {
      setBusy(null);
    }
  };

  const copyDiagnostics = async () => {
    try {
      await navigator.clipboard.writeText(buildCloudMcpSupportBundle({
        health,
        refresh: lastEngineRefresh,
        context: context
          ? {
              workspaceId: context.workspaceId,
              orgId: context.orgId,
              denBaseUrl: context.denBaseUrl,
              serverBaseUrl: context.serverBaseUrl,
            }
          : undefined,
      }));
      setCopyStatus("已将脱敏后的诊断信息复制到剪贴板。");
    } catch {
      setCopyStatus("无法复制诊断信息。");
    }
  };

  const repairAndTest = async () => {
    if (!props.client || !context) {
      setError(missingCloudMcpContextMessage(props));
      return;
    }
    setBusy("repair");
    setError(null);
    try {
      clearCloudMcpDisabledIntent(context);
      const result = await runOpenworkCloudMcpReconciler({
        mode: "repair",
        client: props.client,
        context: { ...context, trigger: "desktop-connect-repair" },
        mintToken: mintCloudControlMcpToken,
        force: true,
        refreshMarginMs: CLOUD_MCP_REFRESH_MARGIN_MS,
      });
      updateHealth(result.health);
      if (!result.health && result.skippedReason === "mint_failed") {
        setError("无法刷新云端认证。请重新登录后重试。");
      }
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "无法修复 Agent 访问权限。");
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (!props.client) {
      setConnectState(null);
      return;
    }
    let cancelled = false;
    void props.client.getConnectState(props.workspaceId)
      .then((state) => {
        if (!cancelled) setConnectState(state);
      })
      .catch(() => {
        if (!cancelled) setConnectState(null);
      });
    return () => {
      cancelled = true;
    };
  }, [health, props.client, props.workspaceId, signedIn]);

  useEffect(() => {
    if (!props.client || !context || !signedIn) {
      updateHealth(null);
      return;
    }
    let cancelled = false;
    setBusy("test");
    setError(null);
    void runOpenworkCloudMcpReconciler({
      mode: "health",
      client: props.client,
      context: { ...context, trigger: "desktop-connect-autocheck" },
      mintToken: mintCloudControlMcpToken,
      refreshMarginMs: CLOUD_MCP_REFRESH_MARGIN_MS,
    })
      .then((result) => {
        if (!cancelled) updateHealth(result.health);
      })
      .catch((nextError) => {
        if (!cancelled) setError(nextError instanceof Error ? nextError.message : "无法测试 Agent 访问权限。");
      })
      .finally(() => {
        if (!cancelled) setBusy(null);
      });
    return () => {
      cancelled = true;
    };
  }, [props.client, props.currentModel, props.workspaceId, signedIn]);

  useEffect(() => {
    if (!props.client || !context || !signedIn || typeof window === "undefined") return;
    const client = props.client;
    let cancelled = false;
    const retryAfterReconnect = () => {
      if (window.navigator.onLine === false) return;
      void runOpenworkCloudMcpReconciler({
        mode: "repair",
        client,
        context: { ...context, trigger: "desktop-connect-online-retry" },
        mintToken: mintCloudControlMcpToken,
        refreshMarginMs: CLOUD_MCP_REFRESH_MARGIN_MS,
      })
        .then((result) => {
          if (cancelled || !result.health) return;
          updateHealth(result.health);
          if (result.health.usable) setError(null);
        })
        .catch((nextError) => {
          if (!cancelled) setError(nextError instanceof Error ? nextError.message : "无法恢复 Agent 访问权限。");
        });
    };

    window.addEventListener("online", retryAfterReconnect);
    return () => {
      cancelled = true;
      window.removeEventListener("online", retryAfterReconnect);
    };
  }, [
    context?.denAuthToken,
    context?.denBaseUrl,
    context?.orgId,
    context?.serverBaseUrl,
    props.client,
    props.currentModel,
    props.workspaceId,
    signedIn,
  ]);

  const canRun = Boolean(props.client && context && signedIn);
  const readyTools = readyCloudMcpToolIds(health);

  if (health?.usable && !connectStateSummary) {
    return (
      <SettingsInset className="flex flex-col gap-3 bg-dls-surface sm:flex-row sm:items-center sm:justify-between" data-testid="agent-access-card">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-base font-semibold text-dls-text">Agent 访问已就绪</div>
            <SettingsStatusBadge label={summary.statusLabel} tone={summary.tone} />
          </div>
          <div className="text-sm text-dls-secondary">
            此工作区可以搜索并运行你所在组织的共享能力。
          </div>
          <div className="flex flex-wrap gap-2 font-mono text-xs text-green-11">
            {readyTools.map((tool) => <span key={tool} className="rounded-md bg-green-3 px-2 py-1">{tool}</span>)}
          </div>
        </div>
        <Button variant="outline" size="sm" disabled={!canRun || busy !== null} onClick={() => void testNow()}>
          {busy === "test" ? "测试中…" : "重新测试"}
        </Button>
      </SettingsInset>
    );
  }

  return (
    <SettingsInset className="space-y-4 bg-dls-surface" data-testid="agent-access-card">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="text-base font-semibold text-dls-text">Agent 对已连接服务的访问</div>
          <div className="max-w-[62ch] text-sm text-dls-secondary">
            让 Agent 使用当前工作区和组织对应的 OpenWork Cloud 工具。
          </div>
        </div>
        <SettingsStatusBadge label={summary.statusLabel} tone={summary.tone} />
      </div>

      <div className="grid gap-2 text-sm text-dls-secondary sm:grid-cols-2">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.14em] text-dls-secondary">首个问题</div>
          <div className="mt-1 text-dls-text">{summary.stageLabel}</div>
        </div>
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.14em] text-dls-secondary">建议操作</div>
          <div className="mt-1 text-dls-text">{summary.recommendedAction}</div>
        </div>
      </div>

      {health?.usable && !connectStateSummary ? (
        <div className="space-y-2 rounded-xl border border-green-6/30 bg-green-2 p-3 text-sm text-green-11">
          <div className="font-medium">已为此工作区验证云端工具</div>
          <div className="flex flex-wrap gap-2 font-mono text-xs">
            {readyTools.map((tool) => <span key={tool} className="rounded-md bg-green-3 px-2 py-1">{tool}</span>)}
          </div>
          <div className="text-xs">
            {health.usableByCurrentModel === null
              ? "未检查当前模型访问权限。"
              : health.usableByCurrentModel
                ? "当前模型可以使用这些云端工具。"
                : "当前模型无法使用这些云端工具。"}
          </div>
        </div>
      ) : null}

      {error ? <SettingsNotice tone="error">{error}</SettingsNotice> : null}

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={!canRun || busy !== null} onClick={() => void testNow()}>
          {busy === "test" ? "测试中…" : "立即测试"}
        </Button>
        <Button size="sm" disabled={!canRun || busy !== null} onClick={() => void repairAndTest()}>
          {busy === "repair" ? "修复中…" : "修复并测试"}
        </Button>
      </div>

      <AgentAccessAdvanced
        health={health}
        engineRefresh={lastEngineRefresh}
        open={advancedOpen}
        onToggle={() => setAdvancedOpen((current) => !current)}
        busyLabel={busy}
        canRun={canRun}
        copyStatus={copyStatus}
        onRefreshEngine={() => void refreshEngineConnection()}
        onCopy={() => void copyDiagnostics()}
      />
    </SettingsInset>
  );
}

function AgentAccessAdvanced(props: {
  health: OpenworkCloudMcpHealth | null;
  engineRefresh: OpenworkCloudMcpEngineRefresh | null;
  open: boolean;
  onToggle: () => void;
  busyLabel: "test" | "repair" | "refresh" | null;
  canRun: boolean;
  copyStatus: string | null;
  onRefreshEngine: () => void;
  onCopy: () => void;
}) {
  const rows = cloudMcpAdvancedRows(props.health);
  const traceLines = cloudMcpProbeTraceLines(props.health?.tools.direct.trace);
  const refreshLines = cloudMcpEngineRefreshLines(props.engineRefresh);
  return (
    <div className="border-t border-dls-border pt-3" data-testid="agent-access-advanced">
      <button
        type="button"
        className="flex items-center gap-1 text-xs font-medium text-dls-secondary transition-colors hover:text-dls-text"
        aria-expanded={props.open}
        onClick={props.onToggle}
      >
        {props.open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        高级诊断
      </button>
      {props.open ? (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!props.canRun || props.busyLabel !== null}
              onClick={props.onRefreshEngine}
            >
              {props.busyLabel === "refresh" ? "正在刷新引擎…" : "刷新引擎连接"}
            </Button>
            <Button variant="outline" size="sm" disabled={!props.health} onClick={props.onCopy}>
              复制脱敏诊断信息
            </Button>
          </div>
          <div className="text-xs text-dls-secondary">
            刷新会让 Agent 引擎断开当前的云端连接并从头重连——引擎不会自行重试失败的连接。复制前诊断信息会自动脱敏。
          </div>
          {props.copyStatus ? <div className="text-xs text-dls-secondary">{props.copyStatus}</div> : null}
          {rows.length ? (
            <div className="grid gap-1.5" data-testid="agent-access-advanced-rows">
              {rows.map((row) => (
                <div key={row.label} className="grid gap-0.5 sm:grid-cols-[11rem_1fr] sm:gap-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-dls-secondary">{row.label}</div>
                  <div
                    className={`break-words font-mono text-xs ${
                      row.tone === "error" ? "text-red-11" : row.tone === "muted" ? "text-dls-secondary" : "text-dls-text"
                    }`}
                  >
                    {row.value}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-dls-secondary">运行「立即测试」以加载此工作区的诊断信息。</div>
          )}
          {traceLines.length ? (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-dls-secondary">直接探测步骤</div>
              <div className="mt-1 space-y-0.5 font-mono text-xs text-dls-text">
                {traceLines.map((line, index) => <div key={`${index}-${line}`}>{line}</div>)}
              </div>
            </div>
          ) : null}
          {refreshLines.length ? (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-dls-secondary">上次引擎刷新</div>
              <div className="mt-1 space-y-0.5 font-mono text-xs text-dls-text">
                {refreshLines.map((line, index) => <div key={`${index}-${line}`}>{line}</div>)}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
