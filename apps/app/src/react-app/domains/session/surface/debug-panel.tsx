/** @jsxImportSource react */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronRight, Copy, Bug, GripHorizontal, RefreshCw, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useDebugRailSlot } from "../panel/debug-rail-slot";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { appBuildInfo } from "@/app/lib/desktop";
import { createClient, unwrap } from "@/app/lib/opencode";
import { createClientV2, isOpencodeV2BaseUrl } from "@/app/lib/opencode-v2-adapter";
import { isDesktopRuntime } from "@/app/lib/runtime-env";
import { toast } from "@/components/ui/sonner";
import type { OpenworkServerClient } from "@/app/lib/openwork-server";
import { sessionContextKey, useWorkspaceSyncStreamStore, workspaceSyncStreamKey } from "../sync/session-sync";
import type { SessionRenderModel } from "../sync/transition-controller";
import { DebugResources, useDebugResources, type DebugActivity } from "./debug-resources";
import { DebugContext } from "./debug-context";
import { DebugProviders, DebugWorkspaceProviders } from "./debug-providers";
import type { ModelRef } from "@/app/types";
import type { ModelAvailabilityResolver } from "./model-availability";

type PanelBounds = { left: number; top: number };

function DiagnosticTable({ rows }: { rows: readonly (readonly [string, string | number])[] }) {
  return (
    <table className="w-full table-fixed text-[11px] leading-4">
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label} className="border-b border-dls-border/50 last:border-0">
            <th scope="row" className="w-28 whitespace-nowrap py-0.5 pr-2 text-left align-top font-normal text-dls-secondary">{label}</th>
            <td className="break-all py-0.5 text-right font-mono text-dls-text">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export type SessionDebugThread = {
  model: SessionRenderModel;
  status: string;
  messageCount: number;
  todoCount: number;
  modelLabel: string;
  waitingOn: string;
  activity: readonly DebugActivity[];
  threadTitle: string;
  selectedModel: ModelRef;
  variant: string | null;
  historyComplete: boolean;
  resolveAvailability?: ModelAvailabilityResolver;
  onCopyThread: () => Promise<void>;
};

export type SessionDebugWorkspace = {
  name: string;
  startupPhase: string;
  providersConnected: number;
  mcpConnected: number;
};

export function SessionDebugPanel(props: {
  client: OpenworkServerClient | null;
  workspaceId: string;
  workspaceRoot: string;
  opencodeBaseUrl: string;
  openworkToken: string;
  thread: SessionDebugThread | null;
  workspace?: SessionDebugWorkspace;
}) {
  const [dismissed, setDismissed] = useState(true);
  const [tab, setTab] = useState("overview");
  const thread = props.thread;
  const queryClient = useQueryClient();
  const contextSession = thread?.model.intendedSessionId === thread?.model.renderedSessionId
    ? thread?.model.intendedSessionId : null;
  const hasRuntime = Boolean(props.client && props.opencodeBaseUrl && props.openworkToken);
  const slot = useDebugRailSlot();
  const panelRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [bounds, setBounds] = useState<PanelBounds>({ left: 0, top: 0 });
  const interaction = useRef<{ x: number; y: number; bounds: PanelBounds; rect: DOMRect } | null>(null);
  const streamKey = workspaceSyncStreamKey({ workspaceId: props.workspaceId, baseUrl: props.opencodeBaseUrl });
  const streamPhase = useWorkspaceSyncStreamStore(state => state.phasesByKey[streamKey]);
  const reconcileHealth = useWorkspaceSyncStreamStore(state => state.reconcileHealthByKey[streamKey]);
  const resources = useDebugResources({ workspaceId: props.workspaceId, sessionId: thread?.model.intendedSessionId ?? "",
    baseUrl: props.opencodeBaseUrl, enabled: !dismissed });

  const diagnostics = useQuery({
    queryKey: ["react-session-debug-health", props.client?.baseUrl, props.workspaceId, props.opencodeBaseUrl],
    enabled: !dismissed && hasRuntime,
    retry: false,
    refetchInterval: dismissed ? false : 15_000,
    queryFn: async ({ signal }) => {
      if (!props.client) throw new Error("No workspace runtime");
      const engine = isOpencodeV2BaseUrl(props.opencodeBaseUrl)
        ? createClientV2(props.opencodeBaseUrl, undefined, { token: props.openworkToken })
        : createClient(props.opencodeBaseUrl, undefined, { mode: "openwork", token: props.openworkToken });
      const started = performance.now();
      const [server, opencode] = await Promise.allSettled([
        props.client.health(),
        engine.global.health({ signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]) }).then(unwrap),
      ]);
      return {
        server: server.status === "fulfilled" ? server.value : null,
        opencode: opencode.status === "fulfilled" ? opencode.value : null,
        latencyMs: Math.round(performance.now() - started),
        checkedAt: new Date().toLocaleTimeString(),
      };
    },
  });
  const build = useQuery({
    queryKey: ["react-session-debug-build"],
    queryFn: () => appBuildInfo(),
    enabled: !dismissed && isDesktopRuntime(),
    staleTime: Infinity,
    retry: false,
  });

  useEffect(() => {
    const fit = () => setBounds({ left: 0, top: 0 });
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2_000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const data = diagnostics.data;
  const connected = data?.server?.ok === true && data?.opencode?.healthy === true;
  const connectionLabel = !hasRuntime ? "无运行时" : diagnostics.isFetching ? "检查中" : !data ? "未检查" : connected ? "已连接" : "健康检查失败";
  const latency = connected && !diagnostics.isFetching ? `${data.latencyMs} ms` : "—";
  const version = build.data?.version ?? import.meta.env.VITE_OPENWORK_APP_VERSION ?? "未知";
  const runtimeRows = [
    [isDesktopRuntime() ? "桌面端" : "Web 应用", version],
    ["OpenCode", data?.opencode?.version ?? "不可用"],
    ["事件流", streamPhase ?? "未启动"],
  ] as const;
  const rows: readonly (readonly [string, string | number])[] = thread ? [
    ["状态", thread.status],
    ["等待对象", thread.waitingOn],
    ["消息 / 待办", `${thread.messageCount} / ${thread.todoCount}`],
    ["模型", thread.modelLabel || "未知"],
    ...runtimeRows,
  ] : [
    ["对话", "未选择"],
    ["工作区名称", props.workspace?.name || "无"],
    ...runtimeRows,
    ["已连接提供商", props.workspace?.providersConnected ?? 0],
    ["已连接 MCP", props.workspace?.mcpConnected ?? 0],
  ];
  const details: readonly (readonly [string, string | number])[] = [
    ...(thread ? [
      ["目标会话", thread.model.intendedSessionId || "—"],
      ["渲染会话", thread.model.renderedSessionId || "—"],
      ["切换状态", thread.model.transitionState],
      ["渲染来源", thread.model.renderSource],
    ] as const : [["启动阶段", props.workspace?.startupPhase ?? "未知"]] as const),
    ["工作区", props.workspaceId || "无"],
    ["OpenWork 服务器", data?.server?.version ?? "不可用"],
    ["构建版本", build.data?.gitSha ?? import.meta.env.VITE_OPENWORK_BUILD_SHA ?? "未知"],
    ["同步失败次数", reconcileHealth?.consecutiveFailures ?? 0],
    ["上次检查", data?.checkedAt ?? "—"],
  ];

  function startInteraction(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = panelRef.current?.getBoundingClientRect();
    if (rect) interaction.current = { x: event.clientX, y: event.clientY, bounds, rect };
  }
  function movePointer(event: PointerEvent<HTMLButtonElement>) {
    const start = interaction.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    setBounds(adjustBounds(start.bounds, start.rect, dx, dy));
  }
  function adjustBounds(previous: PanelBounds, rect: Pick<DOMRect, "left" | "top" | "right" | "bottom">, dx: number, dy: number): PanelBounds {
    return {
      left: previous.left + Math.max(-rect.left, Math.min(dx, window.innerWidth - rect.right)),
      top: previous.top + Math.max(-rect.top, Math.min(dy, window.innerHeight - rect.bottom)),
    };
  }
  function adjustWithKeyboard(event: KeyboardEvent<HTMLButtonElement>) {
    const dx = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const dy = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    const rect = panelRef.current?.getBoundingClientRect();
    const amount = event.shiftKey ? 40 : 10;
    if (!rect) return;
    setBounds(previous => adjustBounds(previous, {
      left: rect.left + previous.left - bounds.left,
      top: rect.top + previous.top - bounds.top,
      right: rect.right + previous.left - bounds.left,
      bottom: rect.bottom + previous.top - bounds.top,
    }, dx * amount, dy * amount));
  }
  async function copyDiagnostics() {
    try {
      await navigator.clipboard.writeText([
        "React session debug", ...rows, ...details,
        ["Connection", connectionLabel], ["Health round trip", latency], ["Event stream", streamPhase ?? "Not started"],
        ...(thread?.activity ?? []).map(item => [item.label, item.state] as const),
        ...resources.map(item => [item.label, `${item.state}${item.elapsedMs === null ? "" : ` (${(item.elapsedMs / 1_000).toFixed(1)}s)`}`] as const),
      ].map(row => typeof row === "string" ? row : `${row[0]}: ${row[1]}`).join("\n"));
      setCopied(true);
    } catch {
      toast.error("无法复制诊断信息，请重试。");
    }
  }

  if (!slot) return null;

  return createPortal(
    <Popover open={!dismissed} onOpenChange={open => {
      setDismissed(!open);
      if (open) setBounds({ left: 0, top: 0 });
    }}>
      <PopoverTrigger render={<Button variant="ghost" size="icon-sm" className="rounded-xl" aria-label="显示会话调试" title="显示会话调试" />}>
        <Bug className="size-4" />
      </PopoverTrigger>
      <PopoverContent ref={panelRef} aria-label="React 会话调试" data-testid="session-debug-panel"
        side="top" align="end" alignOffset={-4} sideOffset={-36} collisionPadding={0}
        style={{ translate: `${bounds.left}px ${bounds.top}px` }}
        className="w-90 gap-0 overflow-hidden rounded-md bg-dls-surface p-0 font-mono text-[11px] text-dls-secondary shadow-sm ring-0 transition-none duration-0 data-open:animate-none data-closed:animate-none"
      >
      <header className="flex shrink-0 items-center gap-1 border-b border-dls-border px-2 py-1">
        <Button variant="ghost" size="sm" className="min-w-0 flex-1 touch-none select-none justify-start h-6 gap-1.5 rounded-sm px-0 text-[11px] font-medium text-dls-text cursor-grab active:cursor-grabbing"
          aria-label="移动会话调试面板" title="拖动以移动；使用方向键微调"
          onPointerDown={startInteraction} onPointerMove={movePointer}
          onPointerUp={() => { interaction.current = null; }} onPointerCancel={() => { interaction.current = null; }}
          onLostPointerCapture={() => { interaction.current = null; }} onKeyDown={adjustWithKeyboard}
        >
          <GripHorizontal className="size-3 shrink-0 text-dls-secondary" /><span className="truncate">React 会话调试</span>
        </Button>
        <Button variant="ghost" size="icon-xs" className="rounded-sm" aria-label={copied ? "已复制诊断信息" : "复制诊断信息"} title="复制诊断信息" onClick={() => void copyDiagnostics()}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        </Button>
        <Button variant="ghost" size="icon-xs" className="rounded-sm" aria-label="关闭会话调试" title="关闭" onClick={() => setDismissed(true)}><X className="size-4" /></Button>
      </header>
      <Tabs value={tab} onValueChange={value => setTab(String(value))} className="min-h-0 flex-1 gap-0 overflow-hidden">
        <TabsList aria-label="会话调试视图" variant="line" className="h-7 w-full shrink-0 justify-start border-b border-dls-border px-2">
          <TabsTrigger value="overview" className="flex-none px-1.5 text-[11px]">概览</TabsTrigger>
          <TabsTrigger value="context" className="flex-none px-1.5 text-[11px]">上下文</TabsTrigger>
          <TabsTrigger value="resources" className="flex-none px-1.5 text-[11px]">资源</TabsTrigger>
          <TabsTrigger value="providers" className="flex-none px-1.5 text-[11px]">提供商</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="max-h-96 min-h-0 overflow-y-auto px-2 py-1">
          <DiagnosticTable rows={rows} />
          <Collapsible>
            <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group h-6 w-full justify-start gap-1 rounded-sm px-0 text-[11px]" />}>
              <ChevronRight className="size-3 transition-transform group-data-panel-open:rotate-90" /> 更多详情
            </CollapsibleTrigger>
            <CollapsibleContent><DiagnosticTable rows={details} /></CollapsibleContent>
          </Collapsible>
        </TabsContent>
        <TabsContent value="context" className="max-h-96 min-h-0 overflow-y-auto px-2 py-1 [overflow-anchor:none]">
          {tab !== "context" || dismissed ? null
            : !thread || !contextSession ? <div className="py-2">打开一个对话以查看其上下文。</div>
            : !hasRuntime || !isOpencodeV2BaseUrl(props.opencodeBaseUrl) ? <div className="py-2">连接到 OpenCode v2 以查看上下文。</div>
            : <DebugContext key={`${props.opencodeBaseUrl}:${props.workspaceId}:${contextSession}`}
              workspaceId={props.workspaceId} sessionId={contextSession} workspaceRoot={props.workspaceRoot}
              baseUrl={props.opencodeBaseUrl} token={props.openworkToken} status={thread.status} messageCount={thread.messageCount} />}
        </TabsContent>
        <TabsContent value="resources" className="max-h-96 min-h-0 overflow-y-auto px-2 py-1 [overflow-anchor:none]">
          <DebugResources resources={resources} activity={thread?.activity ?? []} waitingOn={thread?.waitingOn ?? "未选择对话"} />
        </TabsContent>
        <TabsContent value="providers" className="max-h-96 min-h-0 overflow-y-auto px-2 py-1 [overflow-anchor:none]">
          {tab !== "providers" ? null : !hasRuntime ? <div className="py-2">未连接工作区运行时。</div>
            : thread ? <DebugProviders key={`${props.workspaceId}:${thread.model.intendedSessionId}`}
              workspaceId={props.workspaceId} workspaceRoot={props.workspaceRoot} sessionId={thread.model.intendedSessionId}
              threadTitle={thread.threadTitle} baseUrl={props.opencodeBaseUrl} token={props.openworkToken}
              selectedModel={thread.selectedModel} variant={thread.variant} status={thread.status} messageCount={thread.messageCount}
              historyComplete={thread.historyComplete} resolveAvailability={thread.resolveAvailability} onCopyThread={thread.onCopyThread} />
            : <DebugWorkspaceProviders workspaceRoot={props.workspaceRoot} baseUrl={props.opencodeBaseUrl} token={props.openworkToken} />}
        </TabsContent>
      </Tabs>
      <footer className="flex shrink-0 items-center gap-2 border-t border-dls-border px-1 py-1 text-[11px]">
        <span className={data && !connected ? "pl-1 text-destructive" : "pl-1 text-dls-text"}>{connectionLabel}</span>
        <span className="ml-auto font-mono tabular-nums" title="服务器与引擎健康检查往返延迟（含代理开销）">健康检查 RTT {latency}</span>
        <Button variant="ghost" size="icon-xs" className="rounded-sm" aria-label="刷新诊断信息" title="刷新诊断信息" disabled={!hasRuntime || diagnostics.isFetching} onClick={() => {
          void diagnostics.refetch();
          if (tab === "context" && contextSession) {
            void queryClient.invalidateQueries({ queryKey: sessionContextKey(props.workspaceId, contextSession) });
          }
        }}><RefreshCw className="size-3" /></Button>
        <Button variant="ghost" size="icon-sm" className="rounded-sm" aria-label="隐藏会话调试" title="隐藏会话调试" onClick={() => setDismissed(true)}><Bug className="size-4" /></Button>
      </footer>
      </PopoverContent>
    </Popover>, slot,
  );
}
