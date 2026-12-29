import { useRef, useState, type ReactNode } from "react";
import { featureAnalytics } from "@/app/lib/analytics";
import { useNavigate } from "react-router";
import { AppActionsMenu, getAppUpdatePrompt } from "./app-actions-menu";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { useAppsClient, dashboardManagementReason } from "./use-apps";
import type { DashboardLaunchEndpoint } from "../dashboard/mcp-app-tile";
import { loadSavedAppForDisplay, viewerLocalDate } from "./live-generated-app-model";
import { LiveGeneratedApp, isLiveGeneratedApp, useViewerDay } from "./live-generated-app";
import { GeneratedAppPreview } from "./generated-app-preview";
import { ArtifactWindow } from "@/react-app/shell/artifact-window";
import { DashboardConnectionCard } from "../dashboard/dashboard-connection-card";
import { connectionCardPayloadFromChatToolResult } from "@/components/tools/error-attribution";

export type AppReference = { appId: string; revisionId?: string; receiptId?: string };

export function AppArtifact({ appId, revisionId, receiptId, onClose, onAsk, fallbackEndpoints }: AppReference & { fallbackEndpoints?: DashboardLaunchEndpoint[]; onClose?: () => void; onAsk?: (prompt: string) => Promise<void> }) {
  const { client, orgId, scope, canManage } = useAppsClient();
  const navigate = useNavigate();
  const { timeZone, now } = useViewerDay();
  const cache = useQueryClient();
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const [useInWorkflow, setUseInWorkflow] = useState(true);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const ask = async (prompt: string) => {
    if (!onAsk || asking) return;
    setAsking(true); setAskError(null);
    try { await onAsk(prompt); }
    catch (cause) { setAskError(cause instanceof Error ? cause.message : "无法打开对话，请重试。"); }
    finally { setAsking(false); }
  };
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["app-preview", ...scope, appId, revisionId, receiptId, timeZone, viewerLocalDate(timeZone, now)],
    enabled: Boolean(client && orgId),
    queryFn: () => {
      if (!client || !orgId) throw new Error("请登录后再打开此产物。");
      return loadSavedAppForDisplay(client, orgId, appId, { revisionId, receiptId, timeZone });
    },
  });
  const app = query.isError ? undefined : query.data;
  const openedApp = useRef<string | null>(null);
  const recordOpenedApp = (node: HTMLElement | null) => {
    if (!node || !app?.revision || app.runError || openedApp.current === appId) return;
    const ready = Boolean(app.html && app.payload)
      || (app.view.activeRevisionId === app.revision.id && isLiveGeneratedApp(app.view));
    if (!ready) return;
    openedApp.current = appId;
    featureAnalytics.artifactOpened();
  };
  const toolName = `openwork-cloud_run_artifact_${appId}`;
  const connectionOutput = app?.runError?.connectionCard;
  const connection = connectionCardPayloadFromChatToolResult(toolName, connectionOutput);
  const updatePrompt = canManage ? getAppUpdatePrompt(app) : undefined;
  const onUpdate = onAsk && updatePrompt ? () => void ask(updatePrompt) : undefined;
  const revision = app?.revision;
  const saved = Boolean(revision && app?.view.activeRevisionId === revision.id);
  const save = useMutation({
    mutationFn: async () => {
      if (!canManage || !app?.canManage) throw new Error(dashboardManagementReason);
      if (!client || !orgId || !app || !revision) throw new Error("该产物尚未准备好保存。");
      return client.saveApp(orgId, appId, { revisionId: revision.id, title: name.trim(), useInWorkflow, expectedActiveRevisionId: app.view.activeRevisionId });
    },
    onSuccess: async (view) => {
      setSaveOpen(false);
      setConfirmation(view.useInWorkflow
        ? "已保存到你的看板，产物已可使用。"
        : "已保存到你的看板，需要时可随时打开。");
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["app-preview", ...scope, appId] }),
        cache.invalidateQueries({ queryKey: ["saved-apps", ...scope] }),
      ]);
    },
  });
  if (!client || !orgId) return <p className="p-6 text-sm text-muted-foreground">请登录后再打开此产物。</p>;
  if (query.isPending) return <p className="flex items-center gap-2 p-6 text-sm" role="status"><Loader2 className="size-4 animate-spin" />正在准备产物预览…</p>;
  if (!app) return <div className="space-y-3 p-6"><p role="alert" className="text-sm">{query.error instanceof Error ? query.error.message : "无法打开此产物。"}</p><Button variant="outline" onClick={() => void query.refetch()}>重试</Button></div>;
  const renderPreview = (popOutControl: ReactNode, floating: boolean) => <section ref={recordOpenedApp} className="flex min-h-0 flex-1 flex-col bg-background" aria-label={`${app.view.title} 应用`}>
    <header className="flex items-center gap-2 border-b px-4 py-3" data-app-header>
      <div className="min-w-0 flex-1">
        {floating ? null : <h2 className="truncate text-sm font-medium" title={app.view.title}>{app.view.title}</h2>}
        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground whitespace-nowrap">
          {saved ? <><Check className="size-3 shrink-0" />已保存的产物</> : app.view.activeRevisionId ? "未保存的更改" : "产物草稿"}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {canManage && app.canManage && !saved ? <Button size="sm" disabled={!revision || revision.buildStatus !== "ready"} onClick={() => {
          setName(app.view.title); setUseInWorkflow(app.view.activeRevisionId ? app.view.useInWorkflow !== false : true); setSaveOpen(true); save.reset();
        }}>{app.view.activeRevisionId ? "保存更改" : "保存"}</Button> : null}
        <AppActionsMenu appId={appId} title={app.view.title} canManage={app.canManage} canDelete={app.canManage && app.view.status !== "retired"}
          busy={asking} onUpdate={onUpdate} onDeleted={onClose ?? (() => navigate("/dashboard"))}
          onRun={onAsk && saved ? () => void ask(`使用最新数据运行我保存的产物“${app.view.title}”，并在已保存的产物中显示新结果。`) : undefined}
          onEdit={onAsk ? () => void ask(`帮我改进已保存的产物“${app.view.title}”。请先读取现有源码，询问我想修改什么，然后生成供我保存的草稿预览。`) : undefined} />
        {popOutControl}
        {onClose && !floating ? <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={onClose} aria-label="关闭产物"><X className="size-4" /></Button> : null}
      </div>
    </header>
    <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
      {askError ? <p role="alert" className="text-sm text-destructive">{askError}</p> : null}
      {confirmation ? <p role="status" className="rounded-lg bg-muted p-3 text-sm">{confirmation}</p> : null}
      <p className="text-xs text-muted-foreground">{saved && isLiveGeneratedApp(app.view) ? "实时结果 · 刷新以获取最新数据。" : `${saved ? "结果" : "预览"} · 此视图内的更改仅保留在预览中。`}</p>
      {connection ? <DashboardConnectionCard toolName={toolName} toolCallId={`preview-${appId}-${revisionId ?? "active"}`} output={connectionOutput}
        onConnected={() => { void query.refetch(); }} /> : app.runError ? <div className="space-y-3"><p role="alert" className="text-sm">{app.previewNotice || "无法运行此预览，请重试。"}</p><Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>重试</Button></div> : saved && isLiveGeneratedApp(app.view) && revision ? <LiveGeneratedApp view={app.view} revision={revision} fallbackEndpoints={fallbackEndpoints} /> : app.html && app.payload && revision ? <GeneratedAppPreview html={app.html} payload={app.payload} title={app.view.title} revision={revision} /> : <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="text-sm text-muted-foreground">{app.previewNotice}</p>
        {onUpdate ? <Button variant="outline" size="sm" disabled={asking} onClick={onUpdate}>{asking ? "正在打开对话…" : "更新产物"}</Button> : null}
      </div>}
      {canManage && app.canManage && !saved ? <p className="text-xs text-muted-foreground">你的草稿已保留。可在对话中提出修改意见，随后保存产物即可再次使用。</p> : null}
    </div>
    <Dialog open={canManage && app.canManage && saveOpen} onOpenChange={(open) => { if (!save.isPending) setSaveOpen(open); }}>
      <DialogContent>
        <form onSubmit={(event) => { event.preventDefault(); if (name.trim() && !save.isPending) save.mutate(); }}>
          <DialogHeader><DialogTitle>{app.view.activeRevisionId ? "保存更改" : "保存到看板"}</DialogTitle><DialogDescription>保存此产物以供后续使用，每次新运行都会提供最新结果。</DialogDescription></DialogHeader>
          <div className="space-y-5 py-5">
            <div className="space-y-2"><Label htmlFor={`app-name-${appId}`}>产物名称</Label><Input id={`app-name-${appId}`} value={name} onChange={(event) => setName(event.target.value)} maxLength={255} required autoFocus disabled={save.isPending} /><p className="text-xs text-muted-foreground">我的看板 · 共享设置保持不变</p></div>
            <label className="flex items-start gap-3"><Checkbox checked={useInWorkflow} onCheckedChange={(checked) => setUseInWorkflow(checked === true)} disabled={save.isPending} /><span className="text-sm">将此视图用于后续结果<span className="mt-1 block text-xs text-muted-foreground">新结果将采用此布局。保存不会立即启动或调度运行。</span></span></label>
            {app.view.activeRevisionId ? <p className="text-xs text-muted-foreground">已打开的结果将保留其当前的产物版本。</p> : null}
            {save.error ? <p role="alert" className="text-sm text-destructive">{save.error instanceof Error ? save.error.message : "无法保存此产物，请重试。"}</p> : null}
          </div>
          <DialogFooter><Button type="button" variant="outline" disabled={save.isPending} onClick={() => setSaveOpen(false)}>取消</Button><Button type="submit" disabled={!name.trim() || save.isPending}>{save.isPending ? "正在保存…" : app.view.activeRevisionId ? "保存更改" : "保存"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </section>;
  return <ArtifactWindow title={app.view.title} artifactKey={JSON.stringify([appId, revisionId, receiptId])}>
    {renderPreview}
  </ArtifactWindow>;
}
