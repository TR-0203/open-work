import { useEffect } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router"

import { isDesktopRuntime } from "@/app/lib/runtime-env"
import { toast } from "@/components/ui/sonner"
import { notifyDesktopEvent } from "@/react-app/shell/desktop-notifications"
import { notifyEvent } from "@/react-app/shell/notifications"
import { automationsRoute } from "@/react-app/shell/workspace-routes"
import { useDesktopAutomationsEnabled } from "./automation-availability"
import { dispatchAutomationsStateChanged } from "./automation-events"
import { automationFailureNotices, missedRunBody, missedRunOffer, type AutomationFailureNotice } from "./automation-failure-watch"
import { automationCloudRunAvailable } from "./automation-placement"
import { AUTOMATIONS_SLOW_POLL_MS, describeAutomationError, useAutomationsDenContext } from "./use-automations"

const WATERMARK_KEY_PREFIX = "openwork.automationFailureWatermark.v1:"

function readWatermark(organizationId: string): number | null {
  try {
    const value = Number(window.localStorage.getItem(`${WATERMARK_KEY_PREFIX}${organizationId}`))
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

function writeWatermark(organizationId: string, watermark: number) {
  try {
    window.localStorage.setItem(`${WATERMARK_KEY_PREFIX}${organizationId}`, String(watermark))
  } catch {
  }
}

export function AutomationFailureNotifier() {
  const context = useAutomationsDenContext()
  const { client, organizationId, queryRoot } = context
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const desktopAutomationsEnabled = useDesktopAutomationsEnabled()
  const onDesktop = isDesktopRuntime() && desktopAutomationsEnabled

  const listQuery = useQuery({
    queryKey: [...context.queryRoot, "list"],
    queryFn: () => client!.listAutomations(organizationId!, { limit: 100 }),
    enabled: context.ready,
    refetchInterval: AUTOMATIONS_SLOW_POLL_MS,
    refetchIntervalInBackground: true,
    retry: false,
  })
  const items = listQuery.data?.items

  useEffect(() => {
    if (!items || !organizationId || !client) return
    const { notices, watermark } = automationFailureNotices(items, readWatermark(organizationId))
    writeWatermark(organizationId, watermark)
    if (notices.length === 0) return

    const open = (automationId: string, runId?: string) => navigate(
      `${automationsRoute()}?${new URLSearchParams({ automation: automationId, ...(runId ? { run: runId } : {}) })}`,
    )
    const failed = (error: unknown, automationId: string) => toast.error(describeAutomationError(error), {
      action: { label: "打开", onClick: () => open(automationId) },
    })
    const refresh = async () => {
      await queryClient.invalidateQueries({ queryKey: queryRoot })
      dispatchAutomationsStateChanged()
    }
    const runNow = async (notice: AutomationFailureNotice, inCloud: boolean, queued: string) => {
      try {
        const run = await client.runAutomationNow(organizationId, notice.automationId, inCloud ? { executionTarget: "cloud" } : {})
        await refresh()
        toast.success(queued, { action: { label: "查看", onClick: () => open(notice.automationId, run.id) } })
      } catch (error) {
        failed(error, notice.automationId)
      }
    }
    const moveToCloud = async (notice: AutomationFailureNotice) => {
      try {
        await client.updateAutomation(organizationId, notice.automationId, { executionTarget: "cloud" })
        await refresh()
        toast.success(`${notice.name} 现已在云端运行`, {
          description: "后续运行将在云端启动，即使桌面端离线也能执行。",
          action: { label: "立即运行", onClick: () => void runNow(notice, false, `${notice.name} 已加入云端运行队列`) },
        })
      } catch (error) {
        failed(error, notice.automationId)
      }
    }
    const announceMissed = (notice: AutomationFailureNotice, desktopRunsAhead: boolean, cloudAvailable: boolean) => {
      const offer = missedRunOffer({ desktopRunsAhead, onDesktop, cloudAvailable })
      const body = missedRunBody(notice.body, offer)
      notifyEvent({ kind: "system", severity: "warning", title: notice.title, body, dedupeKey: `automation-run:${notice.runId}` })
      notifyDesktopEvent({ type: "automation.missed", title: notice.title, body })
      const inCloud = offer.run === "cloud"
      toast.warning(notice.title, {
        id: `automation-missed:${notice.runId}`,
        description: body,
        duration: Infinity,
        action: offer.run
          ? { label: inCloud ? "在云端运行" : "立即运行", onClick: () => void runNow(notice, inCloud, inCloud ? `${notice.name} 已加入云端运行队列` : `${notice.name} 已加入运行队列`) }
          : { label: "打开", onClick: () => open(notice.automationId, notice.runId) },
        cancel: offer.moveToCloud ? { label: "迁移到云端", onClick: () => void moveToCloud(notice) } : undefined,
      })
    }

    for (const notice of notices) {
      if (notice.missed) continue
      notifyEvent({ kind: "system", severity: "error", title: notice.title, body: notice.body, dedupeKey: `automation-run:${notice.runId}` })
      notifyDesktopEvent({ type: "automation.failed", title: notice.title, body: notice.body })
      toast.error(notice.title, {
        id: `automation-failed:${notice.runId}`,
        description: notice.body,
        duration: Infinity,
        action: { label: "打开", onClick: () => open(notice.automationId, notice.runId) },
      })
    }
    const missed = notices.flatMap((notice) => notice.missed ? [{ notice, desktopRunsAhead: notice.missed.desktopRunsAhead }] : [])
    if (missed.length === 0) return
    void queryClient.fetchQuery({
      queryKey: [...queryRoot, "execution-targets"],
      queryFn: () => client.listAutomationRunners(organizationId),
      staleTime: AUTOMATIONS_SLOW_POLL_MS,
    }).then(automationCloudRunAvailable, () => false).then((cloudAvailable) => {
      for (const { notice, desktopRunsAhead } of missed) announceMissed(notice, desktopRunsAhead, cloudAvailable)
    })
  }, [client, items, navigate, onDesktop, organizationId, queryClient, queryRoot])

  return null
}
