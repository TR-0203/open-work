import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ellipsis, Play, Sparkles, Trash2, Minus, ExternalLink, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { isLiveGeneratedApp } from "./live-generated-app-model";
import { useAppsClient, dashboardManagementReason } from "./use-apps";
import type { SavedAppDetail } from "@openwork/types/workflows";

export function getAppUpdatePrompt(app?: SavedAppDetail): string | undefined {
  if (!app?.canManage || (!isLiveGeneratedApp(app.view) && (!app.previewNotice || (app.html && app.payload && app.revision)))) return undefined;
  return `Update my existing saved artifact “${app.view.title}” (artifactViewId: ${app.view.id}, configObjectId: ${app.view.configObjectId}). Read its existing source with read_artifact_view before editing. Adapt the artifact to the latest workflow output for this configObjectId. Preserve the existing artifactViewId and configObjectId when saving the revised draft with save_artifact_view; do not recreate the artifact or workflow. Show a draft preview for me to review and explicitly choose Save. Do not autoactivate the draft or change the active revision without my explicit Save.`;
}

export function AppActionsMenu({ appId, title, canManage: appCanManage, canDelete, onDeleted, onRun, onEdit, onUpdate, onRemove, busy, onOpen, onRefresh, refreshing, badge }: {
  onOpen?: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  badge?: ReactNode;
  appId: string;
  title: string;
  canManage: boolean;
  canDelete: boolean;
  onDeleted?: () => void;
  onRun?: () => void;
  onEdit?: () => void;
  onUpdate?: () => void;
  onRemove?: () => void;
  busy?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { client, orgId, scope, canManage: canAdmin } = useAppsClient();
  const canManage = canAdmin && appCanManage;
  const cache = useQueryClient();
  const deletion = useMutation({
    mutationFn: async () => {
      if (!canManage || !canDelete) throw new Error(dashboardManagementReason);
      if (!client || !orgId) throw new Error("请登录后再删除此产物。");
      await client.deleteApp(orgId, appId);
    },
    onSuccess: async () => {
      setOpen(false);
      onDeleted?.();
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["saved-apps", ...scope] }),
        cache.invalidateQueries({ queryKey: ["app-preview", ...scope, appId] }),
      ]);
    },
  });
  const hasActions = Boolean(onOpen || onRefresh || onRun || (canManage && (onEdit || onUpdate || onRemove)));
  const showDelete = canManage && canDelete;
  if (!hasActions && !showDelete) return null;
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className={cn("shrink-0 text-muted-foreground", onOpen && "bg-background/90")} aria-label={`${title} 的产物选项`} disabled={busy}><Ellipsis className="size-4" /></Button>} />
      <DropdownMenuContent align="end" className="w-64 min-w-0 max-w-[calc(100vw-2rem)]">
        {hasActions ? <DropdownMenuGroup>
          {badge ? <DropdownMenuLabel><span className="block">{title}</span>{badge}</DropdownMenuLabel> : null}
          {onOpen ? <DropdownMenuItem onClick={onOpen} aria-label={`打开 ${title}`}><ExternalLink />打开产物</DropdownMenuItem> : null}
          {onRefresh ? <DropdownMenuItem onClick={onRefresh} disabled={refreshing} aria-label={`刷新 ${title}`}><RefreshCw />刷新</DropdownMenuItem> : null}
          {onRun ? <DropdownMenuItem onClick={onRun}><Play />再次运行</DropdownMenuItem> : null}
          {canManage && onEdit ? <DropdownMenuItem onClick={onEdit}><Sparkles />请求修改</DropdownMenuItem> : null}
          {canManage && onUpdate ? <DropdownMenuItem onClick={onUpdate} disabled={busy}><Sparkles />更新产物</DropdownMenuItem> : null}
          {canManage && onRemove ? <DropdownMenuItem onClick={onRemove} aria-label={`从看板中移除 ${title}`}><Minus />从看板中移除</DropdownMenuItem> : null}
        </DropdownMenuGroup> : null}
        {hasActions && showDelete ? <DropdownMenuSeparator /> : null}
        {showDelete ? <DropdownMenuGroup><DropdownMenuItem variant="destructive" aria-label={`删除 ${title}`} onClick={() => { deletion.reset(); setOpen(true); }}><Trash2 />删除产物</DropdownMenuItem></DropdownMenuGroup> : null}
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={showDelete && open} onOpenChange={(next) => { if (!deletion.isPending) setOpen(next); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>确定删除“{title}”吗？</DialogTitle>
          <DialogDescription>此操作将从所有人的看板和产物列表中移除已保存的产物，历史结果仍可查看。</DialogDescription>
        </DialogHeader>
        {deletion.error ? <p role="alert" className="text-sm text-destructive">{deletion.error.message}</p> : null}
        <DialogFooter>
          <Button variant="outline" disabled={deletion.isPending} onClick={() => setOpen(false)}>取消</Button>
          <Button variant="destructive" disabled={deletion.isPending} onClick={() => deletion.mutate()}>{deletion.isPending ? "正在删除…" : "删除产物"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
