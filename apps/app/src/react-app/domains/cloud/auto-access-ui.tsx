import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { OpenworkServerClient } from "@/app/lib/openwork-server";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TaskRecovery } from "@/components/chat/task-recovery";
import { Button } from "@/components/ui/button";
import { PickerNotice } from "../models/picker-notice";
import { FreeEmailVerification } from "./free-email-verification";
import { useState } from "react";
import { useSessionActivityStore } from "../session/status/session-activity-store";
import { useCheckDesktopRestriction } from "./desktop-config-provider";
import { autoAccessRefreshEvent, autoPickerCopy, autoQuietlyUnavailable, autoWallCopy, canRetryAutoAccessWall, freeAutoSwitchedOff, openAlternativeModelPicker, type AutoPickerState, type AutoAccessWall, type DesktopFreeAccessStatus } from "@/app/lib/inference-access";
import { UsageLimitActions, UsageLimitCard, useUsageLimitNavigation, useUsageLimitViewer } from "./usage-limit-card";
import { usageLimitActions } from "./usage-limit-state";
import { useWorkspaceMaybe } from "@/react-app/shell/workspace-provider";
import { useDenAuth, type DenAuthStore } from "./den-auth-provider";
import { isDesktopRuntime } from "@/app/utils";
import { readDenSettings } from "@/app/lib/den";
import { toast } from "@/components/ui/sonner";
import { beginRejectedTurnRecovery, claimRejectedTurnRecovery, type RejectedTurnOwner } from "../session/sync/draft-store";
import { suspendRejectedQueueForSignIn } from "../session/sync/rejected-turn";
import { useUpdateCheckRequestStore } from "../settings/state/update-check-request";
import { HIDE_OPENWORK_CLOUD } from "../settings/aihub-config";
import { useCloudSignIn, type CloudSignInRequest } from "./sign-in-return";

export function AutoRejectedTurnRecoveryBridge() {
  const auth = useDenAuth();
  useEffect(() => {
    const settings = readDenSettings();
    if (auth.status === "signed_in" && auth.verifiedIdentity && auth.verifiedIdentity.organizationId === settings.activeOrgId) {
      claimRejectedTurnRecovery(settings.baseUrl, auth.verifiedIdentity);
    }
  }, [auth.status, auth.verifiedIdentity]);
  return null;
}

export function openAutoUpdate() {
  useUpdateCheckRequestStore.getState().requestUpdateCheck();
  const workspace = window.location.hash.match(/^#(\/workspace\/[^/]+)/)?.[1] ?? "";
  window.location.hash = `${workspace}/settings/updates`;
}

function openCloudAccountSettings() {
  const workspace = window.location.hash.match(/^#(\/workspace\/[^/]+)/)?.[1] ?? "";
  window.location.hash = `${workspace}/settings/cloud-account`;
}

export function openAutoSignIn(
  recovery: { owner: RejectedTurnOwner; id: string } | undefined,
  signIn: (request: CloudSignInRequest) => unknown,
  conversation?: { workspaceId?: string | null; sessionId?: string | null },
) {
  if (recovery && !beginRejectedTurnRecovery(recovery.owner, recovery.id)) {
    toast.error("无法为登录准备你的未发送消息。请先复制内容再继续。");
    return;
  }
  if (recovery) suspendRejectedQueueForSignIn(recovery.owner);
  signIn({ pendingTurn: Boolean(recovery), fallback: openCloudAccountSettings, ...conversation });
}

export function autoAccessStatusQueryKey(auth: Pick<DenAuthStore, "status" | "verifiedIdentity">, baseUrl?: string, workspaceId?: string) {
  return ["auto-access", baseUrl, workspaceId, auth.status, auth.verifiedIdentity];
}

export type AutoAccessWorkspace = { openworkServerClient: OpenworkServerClient | null; workspaceId: string };

export function useObservedAutoAccessSnapshot(override?: AutoAccessWorkspace) {
  const context = useWorkspaceMaybe();
  const workspace = override ?? context;
  const auth = useDenAuth();
  const client = useQueryClient();
  const queryKey = autoAccessStatusQueryKey(auth, workspace?.openworkServerClient?.baseUrl, workspace?.workspaceId);
  const subscribe = useCallback((onChange: () => void) => client.getQueryCache().subscribe(onChange), [client]);
  return useSyncExternalStore(subscribe, () => client.getQueryState<DesktopFreeAccessStatus>(queryKey), () => undefined);
}

export function useObservedAutoAccessStatus(override?: AutoAccessWorkspace) {
  const snapshot = useObservedAutoAccessSnapshot(override);
  return snapshot?.status === "success" ? snapshot.data : undefined;
}

export function openAutoProviderSettings() {
  const workspace = window.location.hash.match(/^#(\/workspace\/[^/]+)/)?.[1] ?? "";
  window.location.hash = `${workspace}/settings/ai`;
}

export function AutoPickerRecovery({ state, code, resetsAt, onRetry, onReload, hasAlternatives = true }: { state: AutoPickerState; code?: string | null; resetsAt?: string | null; onRetry?: () => void | Promise<unknown>; onReload?: () => void | Promise<unknown>; hasAlternatives?: boolean }) {
  const auth = useDenAuth();
  const workspace = useWorkspaceMaybe();
  const client = useQueryClient();
  const signIn = useCloudSignIn();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const checkRestriction = useCheckDesktopRestriction();
  const activeWork = useSessionActivityStore((store) => Object.values(store.statusesByWorkspaceId[workspace?.workspaceId ?? ""] ?? {}).some((status) => ["thinking", "responding", "compacting", "waiting"].includes(status)));
  const observed = useObservedAutoAccessStatus();
  const copy = autoPickerCopy(state, auth.isSignedIn, observed?.minimumVersion, code ?? observed?.code, resetsAt ?? observed?.allowance?.resetsAt);
  const run = async (action: () => void | Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setFailed(false);
    try { await action(); } catch { setFailed(true); } finally { setBusy(false); }
  };
  const retry = async () => {
    await onRetry?.();
    await client.refetchQueries({ queryKey: autoAccessStatusQueryKey(auth, workspace?.openworkServerClient?.baseUrl, workspace?.workspaceId), exact: true, type: "active" });
  };
  const reloadWorkspace = onReload ?? (workspace?.openworkServerClient && workspace.workspaceId ? () => workspace.openworkServerClient!.reloadEngine(workspace.workspaceId) : undefined);
  const reload = reloadWorkspace ? async () => { await reloadWorkspace(); await retry(); } : undefined;
  if (HIDE_OPENWORK_CLOUD || state === "ready" || freeAutoSwitchedOff(observed)) return null;
  if ((code ?? observed?.code) === "email_verification_required" && auth.user?.email) {
    return <PickerNotice action={<FreeEmailVerification key={auth.user.id} email={auth.user.email} />}>{copy.detail}</PickerNotice>;
  }
  return <PickerNotice testId="auto-picker-recovery" action={<>
    {copy.action === "Sign in" ? <Button size="sm" onClick={() => openAutoSignIn(undefined, signIn)}>登录</Button> : null}
    {copy.action === "Update" ? <Button size="sm" onClick={openAutoUpdate}>更新</Button> : null}
    {copy.action === "Retry" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(retry)}>重试</Button> : null}
    {copy.action === "Reload" ? <Button size="sm" variant="outline" disabled={!reload || busy || activeWork || checkRestriction({ restriction: "allowControlSettings" })} title={activeWork ? "请等待此工作区中正在进行的任务完成" : undefined} onClick={() => { if (reload) void run(reload); }}>重新加载</Button> : null}
  </>}>{failed ? "无法刷新 OpenWork Free。请重试或选择其他模型。" : state === "unavailable" && !hasAlternatives ? "OpenWork Free 当前遇到问题。请连接其他模型提供方以继续。" : copy.detail}</PickerNotice>;
}

export function AutoAccessFooter(props: { available: boolean; syncing?: boolean }) {
  if (HIDE_OPENWORK_CLOUD) return null;
  return props.available || props.syncing ? <AutoAccessFooterContent {...props} /> : null;
}

export function useAutoAccess(available: boolean, override?: AutoAccessWorkspace) {
  const context = useWorkspaceMaybe();
  const workspace = override ?? context;
  const auth = useDenAuth();
  const client = workspace?.openworkServerClient;
  const query = useQuery({
    queryKey: autoAccessStatusQueryKey(auth, client?.baseUrl, workspace?.workspaceId),
    enabled: available && isDesktopRuntime() && Boolean(client),
    queryFn: () => client!.desktopFreeStatus(),
    retry: false,
    staleTime: 15_000,
  });
  useEffect(() => {
    if (!available || !client) return;
    const refresh = () => { void query.refetch(); };
    window.addEventListener(autoAccessRefreshEvent, refresh);
    return () => window.removeEventListener(autoAccessRefreshEvent, refresh);
  }, [available, client, query.refetch]);
  return { query, auth };
}

function AutoAccessFooterContent({ available, syncing = false }: { available: boolean; syncing?: boolean }) {
  const { query, auth } = useAutoAccess(available);
  const signIn = useCloudSignIn();
  if ((!available && !syncing) || freeAutoSwitchedOff(query.data) || autoQuietlyUnavailable(query.data)) return null;
  const status = !syncing && query.data?.state === "ready" && auth.status === "signed_out" ? "OpenWork Free 可在此设备上使用" : null;
  if (!status) return null;
  return <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
    <span role="status">{status}</span>
    {auth.status === "signed_out" ? <Button size="sm" variant="ghost" onClick={() => openAutoSignIn(undefined, signIn)}>登录以同步</Button> : null}
  </div>;
}

type AutoAccessNoticeProps = {
  wall: AutoAccessWall;
  sessionId: string;
  workspaceId?: string;
  recovery?: { owner: RejectedTurnOwner; id: string };
  onRetry?: () => void;
};

function formatAutoResetZh(resetsAt: string | undefined, now = Date.now()): string | null {
  const at = resetsAt ? Date.parse(resetsAt) : NaN;
  if (!Number.isFinite(at) || at <= now) return null;
  const minutes = Math.ceil((at - now) / 60_000);
  if (minutes < 60) return `${minutes} 分钟后恢复`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} 小时后恢复`;
  return `于${new Date(at).toLocaleDateString("zh-CN", { weekday: "long" })}恢复`;
}

function FreeAutoLimitCard({ wall, sessionId, workspaceId, recovery, onRetry }: AutoAccessNoticeProps) {
  const viewer = useUsageLimitViewer();
  const signIn = useCloudSignIn();
  const navigate = useUsageLimitNavigation(sessionId, viewer);
  const back = formatAutoResetZh(wall.resetsAt);
  return <div data-testid="auto-access-wall" data-state={wall.state}>
    <UsageLimitCard testId="usage-limit-card" kind="free_auto" title="OpenWork Free 当前额度已用完" onRetry={onRetry}
      reset={back && wall.resetsAt ? <time dateTime={wall.resetsAt} title={new Date(wall.resetsAt).toLocaleString()}>{back}</time> : null}
      actions={<UsageLimitActions actions={usageLimitActions("free_auto", viewer)} onAction={(id) => navigate(id, () => openAutoSignIn(recovery, signIn, { workspaceId, sessionId }))} />} />
  </div>;
}

export function AutoAccessNotice(props: AutoAccessNoticeProps) {
  const onRetry = canRetryAutoAccessWall(props.wall) ? props.onRetry : undefined;
  if (!HIDE_OPENWORK_CLOUD && props.wall.state === "limit") return <FreeAutoLimitCard {...props} onRetry={onRetry} />;
  return <AutoAccessWallNotice {...props} onRetry={onRetry} />;
}

function AutoAccessWallNotice({ wall, sessionId, workspaceId, recovery, onRetry }: AutoAccessNoticeProps) {
  const auth = useDenAuth();
  const signIn = useCloudSignIn();
  const copy = autoWallCopy(wall, HIDE_OPENWORK_CLOUD ? true : auth.isSignedIn);
  const title = HIDE_OPENWORK_CLOUD ? "当前模型不可用或额度已达上限" : copy.title;
  const description = HIDE_OPENWORK_CLOUD ? "请切换到已配置的 AIHub 或其他模型继续对话。" : copy.detail;
  const offerSignIn = !HIDE_OPENWORK_CLOUD && auth.status === "signed_out" && ["limit", "update", "not_offered"].includes(wall.state)
    && wall.code !== "free_not_enrolled" && wall.code !== "managed_models_disabled_for_dpa";
  return <div data-testid="auto-access-wall" data-state={wall.state}>
    <TaskRecovery compact state="paused" title={title} description={description} technicalDetails={copy.technicalDetails}
      onRetry={onRetry} retryTestId="session-error-resume"
      beforeRetry={<>
        {!HIDE_OPENWORK_CLOUD && wall.code === "email_verification_required" && auth.user?.email && <FreeEmailVerification key={auth.user.id} email={auth.user.email} />}
        {offerSignIn ? <Button size="xs" variant="outline" onClick={() => openAutoSignIn(recovery, signIn, { workspaceId, sessionId })}>登录</Button> : null}
        <Button size="xs" variant="ghost" onClick={() => openAlternativeModelPicker(sessionId)}>选择模型</Button>
      </>} />
  </div>;
}
