import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from "react"
import { ComputerHeaderProvider, SessionHeaderComputerSlot } from "../domains/session/surface/composer/session-computer-header"
import { useMutation, useQuery } from "@tanstack/react-query"
import { LockKeyhole, SquarePen } from "lucide-react"
import { useSearchParams } from "react-router"
import { cloudChatSchema, memberSessionSchema } from "@openwork/types/den/remote-sessions"

import { buildDenAuthUrl, clearDenSession, createDenClient, DenApiError, denOriginComparisonKey, readDenSettings, selectDenActiveOrganization, type DenClient, type DenOrgSummary } from "@/app/lib/den"
import { exchangeHandoffAndSignIn } from "@/app/lib/den-handoff"
import { markDesktopSignInInitiated, readOrgSelectionPending } from "@/app/lib/den-sign-in-intent"
import { readSignInReturnTarget, recordSignInReturnTarget } from "@/app/lib/den-sign-in-return"
import { parseManualAuthInput } from "@/app/lib/manual-auth-input"
import { isDesktopRuntime } from "@/app/lib/runtime-env"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { SidebarInset, SidebarProvider, useSidebar } from "@/components/ui/sidebar"
import { SessionHistoryLoading } from "../domains/session/surface/session-history"
import { OwDotTicker } from "./dot-ticker"
import { CloudChatSidebar } from "../domains/session/sidebar/cloud-chat-sidebar"
import { SidebarToggle, HistoryArrows } from "./sidebar-chrome"
import { useViewHistory } from "./view-history"
import { isMacPlatform } from "@/app/utils"
import { remoteThreadKey, type RemoteThreadStart } from "@/lib/remote-session-thread"
import { useDenAuth } from "@/react-app/kernel/den-auth-context"
import { usePlatform } from "@/react-app/kernel/platform"
import { ForcedSigninPage } from "../domains/cloud/forced-signin-page"
import { denWebBillingUrl, OpenWorkWebAccessGateScreen } from "../domains/cloud/openwork-web-access-gate"
import { useOrgFeatureState } from "../domains/cloud/use-org-feature"
import { useAutomationDeploymentEnabled } from "../domains/automations/automation-availability"
import { CloudRunComputerPicker, type CloudRunComputerChoice } from "../domains/session/chat/cloud-run-control"
import { CloudTaskComposer } from "../domains/session/chat/cloud-task-composer"
import { useStartCloudRun } from "../domains/session/chat/use-start-cloud-run"
import { loadCloudChat } from "../domains/session/remote-threads/cloud-chat-open"
import { currentCloudChat, peekCloudChat, type CloudChatAddress } from "../domains/session/remote-threads/cloud-chat-snapshots"
import { RemoteSessionHeader, RemoteSessionSurface } from "../domains/session/remote-threads/remote-session-surface"
import { useFollowRemoteThread, useRemoteThreadStore } from "../domains/session/remote-threads/remote-thread-store"
import { useRemoteHelperScope } from "../domains/session/remote-threads/use-remote-helper-scope"
import { useCommandPaletteShortcut } from "./use-shell-shortcuts"
import { useComposerStateStore } from "../domains/session/surface/composer-state-store"

const CLOUD_CHATS_PATH = "/cloud-chats"
const cloudChatsPath = /^\/cloud-chats\/?$/i

type BrowserLocation = { pathname: string; search: string }

export function cloudChatWebLocation(location: BrowserLocation): BrowserLocation | null {
  if (isDesktopRuntime()) return null
  if (cloudChatsPath.test(location.pathname)) return location
  if (!/^\/signin\/?$/i.test(location.pathname)) return null
  const grant = new URLSearchParams(location.search).get("grant")
  if (!grant) return null
  const target = readSignInReturnTarget()
  if (!target || target.routed) return null
  const [pathname, search = ""] = target.path.split("?", 2)
  if (!cloudChatsPath.test(pathname)) return null
  const params = new URLSearchParams(search)
  params.set("grant", grant)
  return { pathname: CLOUD_CHATS_PATH, search: `?${params}` }
}

function CloudChatNotice({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-6 text-foreground">
      <section className="flex w-full max-w-sm flex-col items-start gap-3">{children}</section>
    </main>
  )
}

function ChatLoading({ label }: { label?: string }) {
  if (label) return <SessionHistoryLoading label={label} />
  return <div className="mx-auto" role="status" aria-label="正在加载 Cloud 对话"><OwDotTicker size="md" /></div>
}

function CloudChatSignIn() {
  const [code, setCode] = useState("")
  const settings = readDenSettings()
  const signInUrl = new URL(buildDenAuthUrl(settings.baseUrl, "sign-in"))
  const manual = signInUrl.searchParams.has("desktopAuth")
  const signIn = useMutation({
    mutationFn: async () => {
      const input = parseManualAuthInput(code)
      if (!input) throw new Error("请输入来自你 OpenWork 服务的登录码。")
      if (input.baseUrl && denOriginComparisonKey(input.baseUrl) !== denOriginComparisonKey(settings.baseUrl)) {
        throw new Error("此登录码属于另一个 OpenWork 服务。")
      }
      const result = await exchangeHandoffAndSignIn(input.grant, {
        baseUrl: settings.baseUrl,
        apiBaseUrl: settings.apiBaseUrl,
        desktopInitiated: true,
      })
      if (!result.ok) throw new Error(result.error)
    },
  })
  return (
    <CloudChatNotice>
      <h1 className="text-lg font-semibold">登录 Cloud 对话</h1>
      <Button
        nativeButton={false}
        render={<a href={signInUrl.href} target={manual ? "_blank" : undefined} rel={manual ? "noreferrer" : undefined} />}
        onClick={() => {
          recordSignInReturnTarget({ path: `${CLOUD_CHATS_PATH}${window.location.search}` })
          markDesktopSignInInitiated()
        }}
      >
        登录 OpenWork
      </Button>
      <details className="w-full text-sm">
        <summary className="cursor-pointer text-muted-foreground">使用登录码</summary>
        <form className="mt-3 flex flex-col items-start gap-2" onSubmit={(event) => {
          event.preventDefault()
          if (code.trim() && !signIn.isPending) signIn.mutate()
        }}>
          <Input type="password" aria-label="登录码" value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" />
          <Button type="submit" size="sm" disabled={!code.trim() || signIn.isPending}>使用登录码登录</Button>
          {signIn.error ? <p role="alert" className="text-muted-foreground">{signIn.error.message}</p> : null}
        </form>
      </details>
    </CloudChatNotice>
  )
}

function ChooseCloudChatOrganization({ client, signOut }: { client: DenClient; signOut: () => void }) {
  const { user } = useDenAuth()
  const settings = readDenSettings()
  const organizations = useQuery({
    queryKey: ["den", "cloud-chat-organizations", settings.baseUrl, user?.id],
    queryFn: () => client.listOrgs(),
    retry: false,
  })
  const select = useMutation({ mutationFn: (org: DenOrgSummary) => selectDenActiveOrganization(org, settings) })
  return (
    <CloudChatNotice>
      <h1 className="text-lg font-semibold">选择你的组织</h1>
      {organizations.isPending ? <ChatLoading /> : null}
      {organizations.isError ? <>
        <p role="alert" className="text-sm text-muted-foreground">无法加载你的组织列表。</p>
        <Button onClick={() => void organizations.refetch()}>重试</Button>
      </> : null}
      {organizations.data?.orgs.length === 0 ? <p className="text-sm text-muted-foreground">请联系管理员邀请你加入 OpenWork 组织。</p> : null}
      {organizations.data?.orgs.map((org) => (
        <Button key={org.id} variant="outline" onClick={() => select.mutate(org)} disabled={select.isPending}>{org.name || org.slug}</Button>
      ))}
      {select.isError ? <p role="alert" className="text-sm text-muted-foreground">无法切换组织，请重试。</p> : null}
      <Button variant="ghost" onClick={signOut}>退出登录</Button>
    </CloudChatNotice>
  )
}

export function CloudChatWeb() {
  const auth = useDenAuth()
  const scope = useRemoteHelperScope()
  const [params] = useSearchParams()
  const [returningFromSignIn] = useState(() => params.has("grant"))
  const { baseUrl, apiBaseUrl, authToken, activeOrgId } = readDenSettings()
  const token = authToken?.trim()
  const client = useMemo(() => token ? createDenClient({ baseUrl, apiBaseUrl, token }) : null, [baseUrl, apiBaseUrl, token])
  const org = activeOrgId?.trim() || null
  const pendingOrganization = readOrgSelectionPending().pending
  if (auth.status === "checking") return <CloudChatNotice><ChatLoading /></CloudChatNotice>
  if (auth.status === "unavailable") return (
    <CloudChatNotice>
      <h1 className="text-lg font-semibold">无法验证你的 OpenWork 登录状态</h1>
      <Button onClick={() => void auth.refresh()}>重试</Button>
    </CloudChatNotice>
  )
  if (!auth.isSignedIn || !client) return returningFromSignIn
    ? <ForcedSigninPage developerMode={false} />
    : <CloudChatSignIn />

  const signOut = () => {
    void client.signOut().catch(() => undefined)
    clearDenSession()
    void auth.refresh()
  }
  if (!org || pendingOrganization) return <ChooseCloudChatOrganization client={client} signOut={signOut} />
  if (!scope || auth.verifiedIdentity?.organizationId !== org) return <CloudChatNotice><ChatLoading /></CloudChatNotice>
  return <CloudChatWebAccess key={scope} org={org} scope={scope} client={client} signOut={signOut} />
}

function CloudChatWebAccess({ org, scope, client, signOut }: { org: string; scope: string; client: DenClient; signOut: () => void }) {
  const platform = usePlatform()
  const settings = readDenSettings()
  const flag = useOrgFeatureState("cloudChats", { memberScope: scope })
  const access = useQuery({
    queryKey: ["den", "cloud-chat-web-access", scope],
    queryFn: () => client.getOpenWorkWebAccess(org),
    enabled: flag.resolved && flag.enabled,
    retry: false,
    refetchOnWindowFocus: "always",
  })
  if (flag.isLoading) return <CloudChatNotice><ChatLoading /></CloudChatNotice>
  if (!flag.resolved || !flag.enabled) return (
    <CloudChatNotice>
      <LockKeyhole className="size-4 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-lg font-semibold">Cloud 对话不可用</h1>
      <p className="text-sm text-muted-foreground">{flag.isError ? "无法检查是否已启用 Cloud 对话。请重新加载重试。" : "请联系管理员为你的组织启用 Cloud 对话。"}</p>
      {flag.isError ? <Button onClick={() => window.location.reload()}>重试</Button> : null}
      <Button variant="ghost" onClick={signOut}>退出登录</Button>
    </CloudChatNotice>
  )
  if (access.isPending) return <CloudChatNotice><ChatLoading /></CloudChatNotice>
  if (access.isError || !access.data?.hasAccess || !access.data.memberHasAccess) return (
    <OpenWorkWebAccessGateScreen
      state={access.isError ? "error" : access.data?.hasAccess ? "not_assigned" : "denied"}
      organizationName={settings.activeOrgName?.trim() ?? ""}
      onManageAccess={() => platform.openLink(denWebBillingUrl(settings.baseUrl))}
      onRetry={() => void access.refetch()}
      onSignOut={signOut}
    />
  )
  return (
    <SidebarProvider className="h-dvh min-h-0 overflow-hidden max-lg:fixed max-lg:inset-x-0 max-lg:top-[var(--chat-viewport-top,0px)] max-lg:h-[var(--chat-viewport-height,100dvh)]">
      <CloudChatLayout org={org} scope={scope} client={client} signOut={signOut} />
    </SidebarProvider>
  )
}

function NewWebChat({ org, scope, client, onOpen }: { org: string; scope: string; client: DenClient; onOpen: (key: string) => void }) {
  const draftKey = JSON.stringify(["new-cloud-chat", scope])
  const [draft, setDraft] = useState(() => useComposerStateStore.getState().sessions[draftKey]?.draft ?? "")
  const [computer, setComputer] = useState<CloudRunComputerChoice | null>()
  const [sending, setSending] = useState(false)
  const dock = useRef<HTMLDivElement>(null)
  const computers = useOrgFeatureState("computers", { memberScope: scope })
  const cloud = useStartCloudRun({ draftKey, onOpen: key => { if (dock.current?.isConnected) onOpen(key) } })
  return (
    <section aria-labelledby="cloud-new-task-title" className="h-full overflow-y-auto overscroll-contain">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-4 sm:px-6">
        <div className="min-h-4 flex-1 lg:grow-[2]" aria-hidden="true" />
        <h1 id="cloud-new-task-title" className="px-2 text-center text-xl font-semibold tracking-tight text-foreground">需要帮你做些什么？</h1>
        <div className="min-h-5 flex-1 lg:grow-0" aria-hidden="true" />
        <div ref={dock} data-cloud-start-composer="">
          {computer?.registered === true ? (
            <p className="mb-2 px-2 text-xs text-muted-foreground">将使用默认模型在 {computer.label} 上运行新会话（仅支持纯文本）。</p>
          ) : null}
          <CloudTaskComposer draft={draft} onDraftChange={setDraft} context={null} busy={sending}
            onRunTask={() => { throw new Error("此对话需要 Cloud 连接。") }}
            cloudThread={{
              draftKey, registered: computer?.registered, running: false, stopping: false, onStop: () => {},
              computerControl: computers.resolved && computers.enabled ? <CloudRunComputerPicker client={client} org={org} scope={scope} selected={computer} busy={sending} onSelect={setComputer} /> : null,
              async send(turn) {
                if (computer && (!computers.resolved || !computers.enabled)) throw new Error("无法验证计算机访问权限，请重试。")
                setSending(true)
                try { await cloud.start({ ...turn, computerId: computer?.id ?? null, noComputer: computer === null, ...(computer?.registered === true ? { registered: true } : {}) }, computers.resolved && computers.enabled) }
                finally { setSending(false) }
              },
            }} />
        </div>
        <div className="hidden lg:block lg:grow-[3] lg:basis-0" aria-hidden="true" />
      </div>
    </section>
  )
}

type CloudChatLink = { kind: "verified"; title: string | null; credential: symbol } | { kind: "unavailable" } | { kind: "error" }

async function readCloudChatLink(client: DenClient, address: CloudChatAddress, credential: symbol, signal: AbortSignal): Promise<CloudChatLink> {
  const result = await loadCloudChat(client, address, signal)
  signal.throwIfAborted()
  if (result.kind === "page") return { kind: "verified", title: result.page.title, credential }
  if (result.kind === "error" && result.code === "cloud_unavailable" && !result.retryable) return { kind: "unavailable" }
  if (result.kind === "error" && result.retryable && result.code !== "invalid_cloud_read") throw new Error("无法刷新此对话。")
  return { kind: "error" }
}

const commandIdSchema = memberSessionSchema.shape.commandId.unwrap().min(1).refine(id => id === id.trim())

async function readCommandStart(client: DenClient, org: string, commandId: string, signal: AbortSignal): Promise<RemoteThreadStart | null> {
  try {
    const { sessions } = await client.listMemberSessions(org, signal)
    signal.throwIfAborted()
    const session = sessions.find(row => row.commandId === commandId)
    if (!session) return null
    const ref = { commandId }
    const key = remoteThreadKey(ref)
    return {
      key, ref, target: "desktop", toolCallId: key, title: session.title?.trim() || "任务", prompt: null,
      sessionId: session.sessionId, workspaceId: session.workspaceId, computerId: session.computerId,
    }
  } catch (error) {
    if (error instanceof DenApiError && (error.status === 403 || error.status === 404)) return null
    throw error
  }
}

function CloudChatLayout({ org, scope, client, signOut }: { org: string; scope: string; client: DenClient; signOut: () => void }) {
  const { commandPaletteOpen, setCommandPaletteOpen } = useCommandPaletteShortcut()
  const automations = useAutomationDeploymentEnabled()
  const [params, setParams] = useSearchParams()
  const { isMobile, open, setOpenMobile } = useSidebar()
  const history = useViewHistory()
  const taskParam = params.get("task")
  const chatParam = params.get("chat")
  const commandRoute = taskParam !== null
  const selected = taskParam ?? chatParam
  const sessionId = !commandRoute && chatParam !== null ? cloudChatSchema.shape.sessionId.safeParse(chatParam).data ?? null : null
  const commandId = taskParam === null ? null : commandIdSchema.safeParse(taskParam).data ?? null
  const threadKey = commandId ? remoteThreadKey({ commandId }) : sessionId ? remoteThreadKey({ sessionId }) : null
  const address = sessionId ? { org, scope, sessionId } : null
  const credential = useMemo(() => Symbol(), [client])
  const commandCredential = useMemo(() => crypto.randomUUID(), [client])
  const command = useQuery({
    queryKey: ["den", "cloud-chat-web-task", scope, commandCredential, commandId],
    queryFn: ({ signal }) => commandId ? readCommandStart(client, org, commandId, signal) : null,
    enabled: Boolean(commandId), gcTime: 0, retry: false,
  })
  const chat = useQuery({
    queryKey: ["den", "cloud-chat-link", scope, sessionId],
    queryFn: ({ signal }) => address ? readCloudChatLink(client, address, credential, signal) : null,
    enabled: Boolean(address),
    gcTime: 0,
    staleTime: 0,
    initialData: (): CloudChatLink | undefined => {
      const snapshot = address && peekCloudChat(address)
      return snapshot ? { kind: "verified", title: snapshot.page.title, credential } : undefined
    },
    initialDataUpdatedAt: () => (address && peekCloudChat(address))?.at,
    retry: false,
  })
  const verifiedTitle = address && currentCloudChat(address) && chat.data?.kind === "verified" && chat.data.credential === credential
    ? chat.data.title?.trim() || "Cloud 对话" : null
  const cloudStart = useMemo<RemoteThreadStart | null>(() => sessionId && threadKey && verifiedTitle ? {
    cloudChat: true, key: threadKey, target: "cloud", sessionId, title: verifiedTitle, ref: { sessionId },
    toolCallId: threadKey, prompt: null, computerId: null, workspaceId: null,
  } : null, [sessionId, threadKey, verifiedTitle])
  const start = commandRoute ? (command.isSuccess ? command.data : null) : cloudStart
  useFollowRemoteThread(start, null, null)
  const hasEntry = useRemoteThreadStore(state => {
    const entry = threadKey ? state.threads[threadKey] : null
    return entry?.organizationId === org && Boolean(entry.start.cloudChat) === !commandRoute
  })
  const opened = start && hasEntry ? start.key : null
  const newChat = useCallback(() => {
    setOpenMobile(false)
    if (selected !== null) setParams({})
  }, [selected, setOpenMobile, setParams])
  const openChat = useCallback((key: string) => {
    if (key.startsWith("command:")) {
      const id = commandIdSchema.safeParse(key.slice("command:".length))
      if (!id.success) return
      setOpenMobile(false)
      if (taskParam !== id.data || chatParam !== null) setParams({ task: id.data })
    } else if (key.startsWith("cloud:")) {
      const id = cloudChatSchema.shape.sessionId.safeParse(key.slice("cloud:".length))
      if (!id.success) return
      setOpenMobile(false)
      if (chatParam !== id.data || taskParam !== null) setParams({ chat: id.data })
    }
  }, [chatParam, taskParam, setOpenMobile, setParams])
  const navigation = useMemo(() => ({ scope, verifiedCloudChat: cloudStart, openParent: newChat, openThread: openChat }), [scope, cloudStart, newChat, openChat])
  const unavailable = commandRoute ? !commandId || command.data === null : !sessionId || chat.data?.kind === "unavailable"
  const selectedQuery = commandRoute ? command : chat
  const paused = selectedQuery.fetchStatus === "paused"
  const failed = selectedQuery.isError || (!commandRoute && chat.data?.kind === "error") || paused
  const retry = () => void selectedQuery.refetch()
  const selectedLabel = commandRoute ? "任务" : "对话"
  const slot = useId()

  return (
    <ComputerHeaderProvider slot={slot}>
      <CloudChatSidebar threadKey={threadKey} onNew={newChat} onOpen={openChat} signOut={signOut} automations={automations}
        searchOpen={commandPaletteOpen} setSearchOpen={setCommandPaletteOpen} />
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden pt-[env(safe-area-inset-top)]" onKeyDown={event => {
        if (event.defaultPrevented || event.repeat || event.altKey || !(isMacPlatform() ? event.metaKey : event.ctrlKey)) return
        if (event.shiftKey && event.key.toLowerCase() === "f") {
          event.preventDefault()
          if (isMobile) setOpenMobile(true)
          setCommandPaletteOpen(true)
        } else if (!event.shiftKey && event.key.toLowerCase() === "n") {
          event.preventDefault()
          newChat()
        }
      }}>
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-4">
          {isMobile || !open ? <><SidebarToggle surface="main" /><HistoryArrows history={history} /></> : null}
          {opened ? <RemoteSessionHeader key={opened} threadKey={opened} navigation={navigation} />
            : selected === null ? <span className="min-w-0 flex-1 truncate text-sm font-medium">新对话</span>
              : unavailable || failed ? <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{commandRoute ? "远程任务" : "Cloud 对话"}</h1>
                : <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{commandRoute ? "远程任务" : "Cloud 对话"}</span>}
          <SessionHeaderComputerSlot slot={slot} />
          {selected !== null && (isMobile || !open) ? (
            <Button variant="ghost" size="icon-sm" className="ms-auto shrink-0 max-lg:size-11" aria-label="新对话" onClick={newChat}>
              <SquarePen strokeWidth={1.5} aria-hidden="true" />
            </Button>
          ) : null}
        </header>
        <div className="flex min-h-0 flex-1 flex-col">
          {selected === null ? <NewWebChat org={org} scope={scope} client={client} onOpen={openChat} />
            : opened ? <>
              {failed ? <div className="shrink-0 border-b border-border px-3 sm:px-6">
                <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 py-1">
                  <p role="status" className="text-xs text-muted-foreground">无法刷新此{selectedLabel}。上次验证时间：{new Date(selectedQuery.dataUpdatedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}。</p>
                  <Button size="sm" variant="ghost" disabled={paused || selectedQuery.isFetching} onClick={retry}>重试</Button>
                </div>
              </div> : null}
              <div className="min-h-0 flex-1"><RemoteSessionSurface key={opened} threadKey={opened} navigation={navigation} /></div>
            </> : (
            <div className="mx-auto w-full max-w-3xl overflow-y-auto px-3 py-8 sm:px-6">
              {unavailable ? (
                <div className="flex flex-col items-start gap-3">
                  <p role="status" className="text-sm text-muted-foreground">此{selectedLabel}不可用。</p>
                  <Button size="sm" variant="outline" onClick={newChat}>开始新对话</Button>
                </div>
              ) : failed ? (
                <div className="flex flex-col items-start gap-3">
                  <p role="alert" className="text-sm text-muted-foreground">{paused ? `当前处于离线状态，重新连接后即可打开此${selectedLabel}。` : `无法打开此${selectedLabel}。`}</p>
                  <Button size="sm" variant="outline" disabled={paused || selectedQuery.isFetching} onClick={retry}>重试</Button>
                </div>
              ) : <ChatLoading label={`正在打开${selectedLabel}`} />}
            </div>
          )}
        </div>
      </SidebarInset>
    </ComputerHeaderProvider>
  )
}
