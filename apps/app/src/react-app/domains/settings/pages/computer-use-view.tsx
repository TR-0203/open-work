/** @jsxImportSource react */
import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, CircleDashed, LoaderCircle, Lock, Monitor, MonitorCheck, MonitorCog, MonitorOff, MonitorX, type LucideIcon } from "lucide-react";
import type { ComputerPermission, ComputerStatus, DesktopCommandResult, PrivateValueSwitch } from "@openwork/types/desktop-ipc";
import { denSessionUpdatedEvent, denSettingsChangedEvent } from "@/app/lib/den-session-events";
import { readGatewayUsageScope, subscribeGatewayUsageScope } from "@/app/lib/gateway-usage-scope";

import { desktopBridge } from "@/app/lib/desktop";
import type { FileSendGrants, OpenworkServerClient } from "@/app/lib/openwork-server";
import { isElectronRuntime, isMacPlatform } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  LayoutSection,
  LayoutSectionItemDescription,
  LayoutSectionItemFootnote,
  LayoutSectionItemTitle,
  LayoutSectionTitle,
  LayoutStack,
} from "../settings-layout";
import { SettingsInset } from "../settings-section";
import { PrivateValueActivityRow, PrivateValueAsk, PrivateValueSecretRow } from "./private-values-settings";

type Busy = "choose" | "reset" | ComputerPermission | null;
type SummaryState = ComputerStatus["readiness"] | "checking" | "off";

const PERMISSIONS: Array<{ id: ComputerPermission; title: string; purpose: string }> = [
  { id: "accessibility", title: "辅助功能", purpose: "在 Mac 应用中使用应用控件、鼠标和键盘。" },
  { id: "screenRecording", title: "录屏", purpose: "查看应用窗口。macOS 中可能称为「录屏与系统录音」。" },
];
const STUCK_AFTER_MS = 15_000;

const SUMMARY: Record<SummaryState, { icon: LucideIcon; label: string; tile: string }> = {
  ready: { icon: MonitorCheck, label: "已就绪", tile: "bg-green-3 text-green-11" },
  "setup-required": { icon: MonitorCog, label: "需要设置", tile: "bg-amber-3 text-amber-11" },
  unsupported: { icon: MonitorOff, label: "不支持", tile: "bg-muted text-muted-foreground" },
  unavailable: { icon: MonitorX, label: "不可用", tile: "bg-muted text-muted-foreground" },
  checking: { icon: Monitor, label: "检查中", tile: "bg-muted text-muted-foreground" },
  off: { icon: Lock, label: "未开启", tile: "bg-muted text-muted-foreground" },
};

const SEEN = "Agent 可以看到它正在使用的应用窗口，其内容会发送至你的 AI 模型提供商。";

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export function ComputerUseView() {
  const enabled = isElectronRuntime();
  return <ComputerUseSettings enabled={enabled} />;
}

export function ComputerUseSettings({ enabled }: { enabled: boolean }) {
  const [status, setStatus] = useState<ComputerStatus | null>(null);
  const [readError, setReadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [opened, setOpened] = useState<Partial<Record<ComputerPermission, number>>>({});
  const [now, setNow] = useState(Date.now);
  const generation = useRef(0);
  const reading = useRef(false);
  const changing = useRef(false);

  async function refresh() {
    if (reading.current || changing.current) return;
    reading.current = true;
    const current = generation.current;
    try {
      const next = await desktopBridge.computerStatus();
      if (current !== generation.current) return;
      setStatus(next);
      setReadError("");
    } catch (cause) {
      if (current === generation.current) setReadError(message(cause));
    } finally {
      reading.current = false;
    }
  }
  const readLatest = useEffectEvent(refresh);
  useEffect(() => {
    if (!enabled) return;
    void readLatest();
    const update = () => { if (document.visibilityState === "visible") void readLatest(); };
    const timer = window.setInterval(update, 1_500);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      generation.current++;
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
      void desktopBridge.computerDismissSetup().catch(() => {});
    };
  }, [enabled]);

  const granted = status?.readiness === "ready";
  useEffect(() => {
    if (!Object.keys(opened).length || granted) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [opened, granted]);

  async function act(action: Exclude<Busy, null>, run: () => Promise<ComputerStatus | unknown>) {
    if (changing.current) return;
    changing.current = true;
    const current = ++generation.current;
    setBusy(action);
    setActionError("");
    try {
      const next = await run();
      if (action === "choose" && current === generation.current) setStatus(next as ComputerStatus);
    } catch (cause) {
      if (current === generation.current) setActionError(message(cause));
    } finally {
      changing.current = false;
      if (current === generation.current) {
        setBusy(null);
        void refresh();
      }
    }
  }

  const openPermission = (permission: ComputerPermission) => {
    setOpened((current) => ({ ...current, [permission]: Date.now() }));
    void act(permission, () => desktopBridge.computerSetup(permission));
  };

  if (!enabled) {
    return (
      <LayoutStack>
        <Summary state="off" detail="此应用中尚未开启电脑操作功能。" />
      </LayoutStack>
    );
  }

  const targets = status?.targets ?? [];
  const computer = targets.find((target) => target.id === status?.targetId)?.label ?? "此电脑";
  const entry = status?.entry.name ?? "OpenWork";
  const verified = readError ? undefined : status?.permissions;
  const missing = PERMISSIONS.filter((permission) => verified?.[permission.id] !== true);
  const nextPermission = missing[0]?.id;
  const showPermissions = status?.placement === "local" && isMacPlatform() && !["unsupported", "unavailable"].includes(status.readiness);
  const helper = <span className="font-medium text-foreground" data-testid="settings-computer-entry">{entry}</span>;
  const state: SummaryState = readError ? "unavailable" : status?.readiness ?? "checking";
  const detail = readError ? `无法检查此电脑。${readError}`
    : !status ? undefined
      : status.readiness === "ready" ? `所有对话都可以使用${status.placement === "local" ? "此电脑" : computer}上的应用。Agent 工作时，对话中会显示实时画面，并提供「接管」和「停止」按钮。`
        : showPermissions && status.readiness === "setup-required" ? (missing.length === 1 ? `请在下方开启「${missing[0].title}」。` : "请在下方开启这两项 macOS 权限。")
          : status.detail;

  return (
    <LayoutStack>
      <Summary state={state} detail={detail} error={actionError}>
        {targets.length > 1 ? (
          <Select
            value={status?.targetId}
            items={targets.map((target) => ({ value: target.id, label: target.label }))}
            disabled={busy !== null}
            onValueChange={(value) => {
              if (value && value !== status?.targetId) void act("choose", () => desktopBridge.computerChoose(value));
            }}
          >
            <SelectTrigger className="w-44" aria-label="电脑" data-testid="settings-computer-target">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {targets.map((target) => <SelectItem key={target.id} value={target.id}>{target.label}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        ) : status ? <span className="text-sm text-muted-foreground">{computer}</span> : null}
      </Summary>

      {showPermissions ? (
        <LayoutSection>
          <Group
            title="macOS 权限"
            count={verified ? `已开启 ${PERMISSIONS.length - missing.length} / ${PERMISSIONS.length}` : undefined}
            footnote={missing.length
              ? <>在「系统设置」中开启 {helper}（OpenWork 用于电脑操作的辅助程序）。如果 macOS 提示「退出并重新打开」，选择任意一项即可：OpenWork 会保持打开。{SEEN}</>
              : <>macOS 已在 {helper}（OpenWork 用于电脑操作的辅助程序）下同时列出这两项权限。{SEEN}</>}
          >
            {PERMISSIONS.map((permission) => {
              const on = verified?.[permission.id] === true;
              const openedAt = opened[permission.id];
              const waiting = !on && openedAt !== undefined;
              const stuck = waiting && now - openedAt > STUCK_AFTER_MS;
              return (
                <Row key={permission.id} data-testid={`settings-computer-permission-${permission.id}`} data-state={on ? "done" : waiting ? "waiting" : "todo"}>
                  <span className="flex h-5 shrink-0 items-center" aria-hidden>
                    {on ? <CircleCheck className="size-4 text-green-11" />
                      : waiting ? <LoaderCircle className="size-4 animate-spin text-amber-11 motion-reduce:animate-none" />
                        : <CircleDashed className="size-4 text-muted-foreground" />}
                  </span>
                  <RowText>
                    <LayoutSectionItemTitle>{permission.title}</LayoutSectionItemTitle>
                    <LayoutSectionItemDescription>{permission.purpose}</LayoutSectionItemDescription>
                    {stuck ? (status?.entry.ours
                      ? <div className="-ml-3 pt-1"><Button size="sm" variant="ghost" disabled={busy !== null} aria-busy={busy === "reset"} data-testid={`settings-computer-reset-${permission.id}`} onClick={() => void act("reset", () => desktopBridge.computerResetPermission(permission.id))}>已经开启？重置并重新请求</Button></div>
                      : <LayoutSectionItemFootnote className="pt-1">已经开启？请使用减号按钮将 {entry} 从列表中移除，然后再重新添加。</LayoutSectionItemFootnote>) : null}
                  </RowText>
                  <div className="ml-auto flex shrink-0 items-center gap-3 self-center">
                    <span className={cn("text-sm", on ? "text-muted-foreground" : waiting ? "text-amber-11" : "sr-only")}>
                      {on ? "已开启" : waiting ? "等待 macOS 授权" : "已关闭"}
                    </span>
                    {!on ? (
                      <Button size="sm" variant={nextPermission === permission.id ? "default" : "outline"} disabled={busy !== null || !verified} aria-busy={busy === permission.id} onClick={() => openPermission(permission.id)}>
                        打开{permission.title}设置
                      </Button>
                    ) : null}
                  </div>
                </Row>
              );
            })}
          </Group>
        </LayoutSection>
      ) : null}
    </LayoutStack>
  );
}

function Summary({ state, detail, error, children }: { state: SummaryState; detail?: string; error?: string; children?: ReactNode }) {
  const { icon: Icon, label, tile } = SUMMARY[state];
  return (
    <SettingsInset className="flex items-center gap-4 border-border">
      <div aria-hidden className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg", tile)}>
        <Icon className="size-5" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div
          role="status"
          data-testid={state === "off" ? undefined : "settings-computer-status"}
          data-state={state}
          className="text-sm font-medium text-foreground"
        >
          {state === "checking" ? <><span className="sr-only">{label}</span><Skeleton className="my-1 h-3 w-16 rounded-sm motion-reduce:animate-none" /></> : label}
        </div>
        {detail ? <p className="text-sm text-muted-foreground">{detail}</p>
          : state === "checking" ? <Skeleton className="my-1 h-3 w-72 max-w-full rounded-sm motion-reduce:animate-none" /> : null}
        {error ? <p role="alert" className="text-sm text-red-11">{error}</p> : null}
      </div>
      {children}
    </SettingsInset>
  );
}

function Group({ title, count, footnote, children }: { title: string; count?: string; footnote?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <LayoutSectionTitle>{title}</LayoutSectionTitle>
        {count ? <span className="text-sm tabular-nums text-muted-foreground">{count}</span> : null}
      </div>
      <ul className="flex flex-col divide-y divide-border border-y border-border">{children}</ul>
      {footnote ? <LayoutSectionItemFootnote>{footnote}</LayoutSectionItemFootnote> : null}
    </div>
  );
}

function Row({ className, ...props }: ComponentProps<"li">) {
  return <li className={cn("flex min-h-12 flex-wrap items-start gap-x-3 gap-y-2 py-3", className)} {...props} />;
}

function RowText({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">{children}</div>;
}

export type FileSendGrantsClient = Pick<OpenworkServerClient, "listFileSendGrants" | "removeFileSendGrant">;

const FILE_SEND_KINDS: Record<string, string> = {
  drive_upload_file: "上传到 Google Drive",
  drive_push_file: "将文件保存回原云盘",
  gmail_create_draft_with_attachments: "将文件添加到 Gmail 草稿附件",
  outlook_create_draft_with_attachments: "将文件添加到 Outlook 草稿附件",
};

export function RememberedFileSends({ client }: { client?: FileSendGrantsClient | null }) {
  const [state, setState] = useState<FileSendGrants | null>(null);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const generation = useRef(0);

  async function refresh() {
    const current = ++generation.current;
    setError("");
    if (!client) { setState(null); return; }
    try {
      const next = await client.listFileSendGrants();
      if (current === generation.current) setState(next);
    } catch (cause) {
      if (current === generation.current) { setState(null); setError(`无法检查始终允许的文件发送权限。请重试。${message(cause)}`); }
    }
  }
  const readLatest = useEffectEvent(refresh);
  useEffect(() => {
    void readLatest();
    const focus = () => { if (document.visibilityState === "visible") void readLatest(); };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    window.addEventListener(denSessionUpdatedEvent, focus);
    window.addEventListener(denSettingsChangedEvent, focus);
    return () => {
      generation.current++;
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
      window.removeEventListener(denSessionUpdatedEvent, focus);
      window.removeEventListener(denSettingsChangedEvent, focus);
    };
  }, [client]);

  async function remove(id: string) {
    if (removing || !client) return;
    const current = ++generation.current;
    setRemoving(id);
    setError("");
    try {
      const next = await client.removeFileSendGrant(id);
      if (current === generation.current) setState(next);
    } catch (cause) {
      if (current === generation.current) setError(`无法移除权限。请重试。${message(cause)}`);
    } finally {
      setRemoving(null);
    }
  }

  const grants = state?.enabled ? state.grants : [];
  if (!grants.length && !error) return null;
  return (
    <LayoutSection id="always-allowed-file-sends">
      <Group title="始终允许的文件发送" count={grants.length ? `${grants.length}` : undefined}>
        {grants.map((grant) => {
          const kind = FILE_SEND_KINDS[grant.kind] ?? grant.kind;
          return (
            <Row key={grant.id} className="items-center">
              <RowText>
                <LayoutSectionItemTitle className="flex-wrap gap-x-3">{kind}</LayoutSectionItemTitle>
                <LayoutSectionItemDescription className="break-all text-xs">
                  位于 <span dir="ltr" className="font-mono">{grant.directory}</span> 的文件，使用 {grant.account === "source" ? "各文件来源账号" : <span dir="ltr" className="font-mono">{grant.account}</span>}
                </LayoutSectionItemDescription>
              </RowText>
              <Button size="sm" variant="outline" className="ml-auto shrink-0" disabled={removing !== null} aria-busy={removing === grant.id} aria-label={`移除：从 ${grant.directory} 执行 ${kind}`} onClick={() => void remove(grant.id)}>移除</Button>
            </Row>
          );
        })}
        {error ? (
          <Row className="items-center">
            <div role="alert" className="min-w-0 flex-1 basis-64 text-sm text-red-11">{error}</div>
            <Button size="sm" variant="outline" className="ml-auto shrink-0" onClick={() => void refresh()}>重试</Button>
          </Row>
        ) : null}
      </Group>
    </LayoutSection>
  );
}

export function RememberedFileSharing() {
  const [state, setState] = useState<DesktopCommandResult<"computerListFileGrants"> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const generation = useRef(0);

  async function refresh(clearIdentity = false) {
    const current = ++generation.current;
    setState((previous) => clearIdentity ? null : previous ? { enabled: previous.enabled, grants: [] } : null);
    setLoading(true);
    setError("");
    try {
      const next = await desktopBridge.computerListFileGrants();
      if (current === generation.current) setState(next);
    } catch (cause) {
      if (current === generation.current) setError(`无法检查已记住的文件共享。请重试。${message(cause)}`);
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }
  const readLatest = useEffectEvent(refresh);
  useEffect(() => {
    if (!isElectronRuntime()) return;
    void readLatest(true);
    const focus = () => { if (document.visibilityState === "visible") void readLatest(); };
    const identity = () => { void readLatest(true); };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    window.addEventListener(denSessionUpdatedEvent, identity);
    window.addEventListener(denSettingsChangedEvent, identity);
    return () => {
      generation.current++;
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
      window.removeEventListener(denSessionUpdatedEvent, identity);
      window.removeEventListener(denSettingsChangedEvent, identity);
    };
  }, []);

  async function remove(id: string) {
    if (removing) return;
    const current = generation.current;
    setRemoving(id);
    setError("");
    try {
      const result = await desktopBridge.computerRemoveFileGrant(id);
      if (!result.ok) throw new Error("未能移除权限。");
      if (current === generation.current) await refresh();
    } catch (cause) {
      if (current === generation.current) setError(`无法移除权限。请重试。${message(cause)}`);
    } finally {
      setRemoving(null);
    }
  }

  if (!state?.enabled && !error) return null;
  const grants = state?.grants ?? [];
  return (
    <LayoutSection id="remembered-file-sharing">
      <Group
        title="已记住的文件共享"
        count={!loading && grants.length ? `${grants.length} 个文件夹` : undefined}
      >
        {loading ? (
          <Row aria-label="正在检查已记住的文件共享" className="items-center">
            <RowText>
              <Skeleton className="my-1 h-3 w-48 rounded-sm motion-reduce:animate-none" />
              <Skeleton className="my-1 h-3 w-72 max-w-full rounded-sm motion-reduce:animate-none" />
            </RowText>
            <Skeleton className="ml-auto h-8 w-18 shrink-0 rounded-xl motion-reduce:animate-none" />
          </Row>
        ) : grants.map((grant) => (
          <Row key={grant.id} className="items-center">
            <RowText>
              <LayoutSectionItemTitle className="flex-wrap gap-x-3 break-all">
                <span dir="ltr" className="font-mono">{grant.origin}</span>
                {grant.blocked ? <span role="status" className="inline-flex items-center gap-1 text-xs font-normal text-muted-foreground"><Lock aria-hidden className="size-3" />已被你的组织禁用</span> : null}
              </LayoutSectionItemTitle>
              <LayoutSectionItemDescription className="break-all font-mono text-xs"><span dir="ltr">{grant.folder}</span></LayoutSectionItemDescription>
            </RowText>
            <Button size="sm" variant="outline" className="ml-auto shrink-0" disabled={removing !== null} aria-busy={removing === grant.id} aria-label={`移除与 ${grant.origin} 对 ${grant.folder} 的文件共享`} onClick={() => void remove(grant.id)}>移除</Button>
          </Row>
        ))}
        {!loading && !error && state?.enabled && !grants.length ? (
          <Row className="items-center">
            <LayoutSectionItemDescription>暂无自动共享的文件夹。批准浏览器上传时选择一个文件夹即可记住该授权。</LayoutSectionItemDescription>
          </Row>
        ) : null}
        {error ? (
          <Row className="items-center">
            <div role="alert" className="min-w-0 flex-1 basis-64 text-sm text-red-11">{error}</div>
            <Button size="sm" variant="outline" className="ml-auto shrink-0" onClick={() => void refresh()}>重试</Button>
          </Row>
        ) : null}
      </Group>
    </LayoutSection>
  );
}

const PRIVATE_VALUES_REFRESH_MS = 15_000;

const PRIVATE_VALUE_SWITCHES: Array<{ name: PrivateValueSwitch; title: string; description: string }> = [
  { name: "commands", title: "从命令获取私密值", description: "OpenWork 运行你批准的命令（例如你的密码管理器），并将其输出填入所需位置：网站输入框、程序或请求。" },
  { name: "paste", title: "在卡片中粘贴私密值", description: "Agent 请求时，你将值粘贴到 OpenWork 自己的卡片中，它会直接发送到所需位置。" },
  { name: "keep", title: "在当前对话中保留已粘贴的值", description: "允许将你粘贴的值保留到对话结束或退出 OpenWork，从而只需粘贴一次。" },
];

function OrganizationSet({ children = "由你的组织设置" }: { children?: ReactNode }) {
  return <span role="status" className="inline-flex items-center gap-1 text-xs font-normal text-muted-foreground"><Lock aria-hidden className="size-3" />{children}</span>;
}

export function PrivateValues() {
  const client = useQueryClient();
  const subscribe = useCallback((notify: () => void) => {
    const stopScope = subscribeGatewayUsageScope(notify);
    const stopValues = window.__OPENWORK_ELECTRON__?.computer?.onPrivateValues?.(() => { void client.invalidateQueries({ queryKey: ["private-values"] }); });
    return () => { stopScope(); stopValues?.(); };
  }, [client]);
  const identity = useSyncExternalStore(subscribe, () => readGatewayUsageScope().generation);
  const listed = useQuery({
    queryKey: ["private-values", identity],
    queryFn: () => desktopBridge.computerListPrivateValues(),
    enabled: isElectronRuntime(),
    gcTime: 0,
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: PRIVATE_VALUES_REFRESH_MS,
  });
  const [failed, setFailed] = useState("");
  const [changing, setChanging] = useState<string | null>(null);
  const state = listed.data;
  const error = failed || (listed.error ? `无法检查私密值。请重试。${message(listed.error)}` : "");

  async function refresh() {
    setFailed("");
    await listed.refetch();
  }

  async function change(id: string, problem: string, action: () => Promise<{ ok: boolean }>) {
    if (changing) return;
    setChanging(id);
    setFailed("");
    try {
      if (!(await action()).ok) throw new Error("未做任何更改。");
      await listed.refetch();
    } catch (cause) {
      setFailed(`${problem} 请重试。${message(cause)}`);
    } finally {
      setChanging(null);
    }
  }

  if (!state?.enabled) return null;
  const { ask, organization, switches, secrets, activity } = state;
  const locked: Record<PrivateValueSwitch, boolean> = {
    commands: organization.commands === "blocked",
    paste: organization.paste === "blocked",
    keep: organization.paste === "blocked",
  };
  const on: Record<PrivateValueSwitch, boolean> = {
    commands: switches.commands && !locked.commands,
    paste: switches.paste && !locked.paste,
    keep: switches.keep && switches.paste && !locked.keep,
  };
  const notes = [
    organization.fills === "blocked" ? "你的组织禁止在网站上自动填充私密值。"
      : organization.fills === "limited" ? "你的组织限制了可自动填充私密值的网站范围。"
      : organization.fills === "ask" ? "你的组织要求每次填充前都询问你，因此不提供「始终允许」。" : null,
    organization.runs === "blocked" ? "你的组织禁止将私密值提供给程序。"
      : organization.runs === "limited" ? "你的组织限制了可接收私密值的程序范围。" : null,
  ].filter((note): note is string => note !== null);
  return (
    <LayoutSection id="private-values">
      <Group title="私密值">
        <Row>
          <PrivateValueAsk ask={ask} busy={changing !== null} onChoose={(dial) => void change("ask", "无法更改设置。", () => desktopBridge.computerSetPrivateValueAsk(dial))} />
        </Row>
      </Group>
      <Group title="私密值来源" footnote={notes.length ? <span data-testid="settings-private-values-organization">{notes.join(" ")}</span> : null}>
        {PRIVATE_VALUE_SWITCHES.map(({ name, title, description }) => (
          <Row key={name} className="items-center" data-testid={`settings-private-values-${name}`}>
            <RowText>
              <LayoutSectionItemTitle className="flex-wrap gap-x-3">
                {title}
                {locked[name] ? <OrganizationSet />
                  : name === "commands" && organization.commands === "limited" ? <OrganizationSet>部分命令由你的组织设置</OrganizationSet> : null}
              </LayoutSectionItemTitle>
              <LayoutSectionItemDescription>{description}</LayoutSectionItemDescription>
            </RowText>
            <Switch
              className="ml-auto shrink-0"
              aria-label={title}
              checked={on[name]}
              disabled={locked[name] || changing !== null || (name === "keep" && !on.paste)}
              onCheckedChange={(checked) => void change(name, "无法更改设置。", () => desktopBridge.computerSetPrivateValueSwitch(name, checked))}
            />
          </Row>
        ))}
        {error ? (
          <Row className="items-center">
            <div role="alert" className="min-w-0 flex-1 basis-64 text-sm text-red-11">{error}</div>
            <Button size="sm" variant="outline" className="ml-auto shrink-0" onClick={() => void refresh()}>重试</Button>
          </Row>
        ) : null}
      </Group>
      <div data-testid="settings-private-values-secrets">
        <Group title="Agent 可使用的密钥" count={secrets.length ? `${secrets.length} 个密钥` : undefined}>
          {secrets.length ? secrets.map((secret) => (
            <PrivateValueSecretRow key={secret.id} secret={secret} changing={changing} remove={(kind, id) => void change(id,
              kind === "kept" || kind === "remembered" ? "无法忘记该项。" : "无法移除该项。", () => desktopBridge.computerRemovePrivateValue(kind, id))} />
          )) : <Row className="items-center"><LayoutSectionItemDescription>暂无内容。当你在对话中或设为始终允许某项密钥后，它会显示在此处。</LayoutSectionItemDescription></Row>}
        </Group>
      </div>
      <div data-testid="settings-private-values-activity">
        <Group title="使用记录">
          {activity.length ? [...activity].sort((a, b) => b.at - a.at).map((entry) => <PrivateValueActivityRow key={entry.id} entry={entry} />)
            : <Row className="items-center"><LayoutSectionItemDescription>自 OpenWork 启动以来暂无使用记录。</LayoutSectionItemDescription></Row>}
        </Group>
      </div>
    </LayoutSection>
  );
}
