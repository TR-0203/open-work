import type {
  AutomationDetail,
  AutomationExecutionTargetList,
  AutomationList,
  AutomationRun,
  AutomationRunRange,
  AutomationRunReceipt,
  CreateAutomation,
  CreateCloudAutomation,
  RunAutomationNow,
  SharedAutomationList,
  UpdateAutomation,
} from "@openwork/types/automations"
import { openworkServerInfo } from "@/app/lib/desktop"
import { isLoopbackOpenworkServerUrl } from "@/app/lib/openwork-server"
import type { DenClient } from "@/app/lib/den"

async function localAutomationRequest<T>(
  path: string,
  options: { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: unknown } = {},
): Promise<T> {
  const info = await openworkServerInfo()
  if (!info?.running || !info.baseUrl || !isLoopbackOpenworkServerUrl(info.baseUrl)) {
    throw new Error("本地 OpenWork 服务未运行，无法读取定时任务。")
  }
  const baseUrl = info.baseUrl.replace(/\/+$/, "")
  const headers: Record<string, string> = {
    Accept: "application/json",
  }
  if (info.ownerToken) headers.Authorization = `Bearer ${info.ownerToken}`
  if (info.hostToken) headers["X-OpenWork-Host-Token"] = info.hostToken
  if (options.body !== undefined) headers["Content-Type"] = "application/json"

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  })
  const text = await response.text()
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = null
  }
  if (!response.ok) {
    const message = typeof parsed === "object" && parsed !== null && "message" in parsed && typeof (parsed as { message?: unknown }).message === "string"
      ? (parsed as { message: string }).message
      : `本地定时任务请求失败（HTTP ${response.status}）`
    throw new Error(message)
  }
  return parsed as T
}

export function createLocalAutomationsClient(): DenClient {
  const adapter = {
    baseUrls: { apiBaseUrl: "http://127.0.0.1", appBaseUrl: "http://127.0.0.1" },

    async listAutomations(
      _orgId: string,
      _options: { cursor?: string; limit?: number } = {},
    ): Promise<AutomationList> {
      return localAutomationRequest<AutomationList>("/local-automations")
    },

    async getAutomation(_orgId: string, automationId: string): Promise<AutomationDetail> {
      return localAutomationRequest<AutomationDetail>(`/local-automations/${encodeURIComponent(automationId)}`)
    },

    async createAutomation(_orgId: string, input: CreateAutomation): Promise<AutomationDetail> {
      return localAutomationRequest<AutomationDetail>("/local-automations", {
        method: "POST",
        body: input,
      })
    },

    async createCloudAutomation(_orgId: string, input: CreateCloudAutomation): Promise<AutomationDetail> {
      return localAutomationRequest<AutomationDetail>("/local-automations", {
        method: "POST",
        body: input,
      })
    },

    async updateAutomation(_orgId: string, automationId: string, input: UpdateAutomation): Promise<AutomationDetail> {
      return localAutomationRequest<AutomationDetail>(`/local-automations/${encodeURIComponent(automationId)}`, {
        method: "PATCH",
        body: input,
      })
    },

    async activateAutomation(_orgId: string, automationId: string): Promise<AutomationDetail> {
      return localAutomationRequest<AutomationDetail>(`/local-automations/${encodeURIComponent(automationId)}/activate`, {
        method: "POST",
        body: {},
      })
    },

    async deactivateAutomation(_orgId: string, automationId: string): Promise<AutomationDetail> {
      return localAutomationRequest<AutomationDetail>(`/local-automations/${encodeURIComponent(automationId)}/deactivate`, {
        method: "POST",
        body: {},
      })
    },

    async archiveAutomation(_orgId: string, automationId: string): Promise<AutomationDetail> {
      return localAutomationRequest<AutomationDetail>(`/local-automations/${encodeURIComponent(automationId)}/archive`, {
        method: "POST",
        body: {},
      })
    },

    async runAutomationNow(_orgId: string, automationId: string, _options: RunAutomationNow = {}): Promise<AutomationRun> {
      const payload = await localAutomationRequest<{ run: AutomationRun }>(
        `/local-automations/${encodeURIComponent(automationId)}/run`,
        { method: "POST", body: {} },
      )
      return payload.run
    },

    async listAutomationRuns(
      _orgId: string,
      automationId: string,
      _options: { cursor?: string; limit?: number } = {},
    ): Promise<{ items: AutomationRun[]; nextCursor: string | null }> {
      return localAutomationRequest<{ items: AutomationRun[]; nextCursor: string | null }>(
        `/local-automations/${encodeURIComponent(automationId)}/runs`,
      )
    },

    async listAutomationRunsInRange(
      _orgId: string,
      options: { from: number; to: number; cursor?: string; limit?: number },
    ): Promise<AutomationRunRange> {
      const params = new URLSearchParams({ from: String(options.from), to: String(options.to) })
      return localAutomationRequest<AutomationRunRange>(`/local-automations/runs/range?${params.toString()}`)
    },

    async getAutomationRun(_orgId: string, runId: string): Promise<AutomationRunReceipt> {
      return localAutomationRequest<AutomationRunReceipt>(`/local-automations/runs/${encodeURIComponent(runId)}`)
    },

    async cancelAutomationRun(_orgId: string, runId: string): Promise<AutomationRun> {
      const payload = await localAutomationRequest<{ run: AutomationRun }>(
        `/local-automations/runs/${encodeURIComponent(runId)}/cancel`,
        { method: "POST", body: {} },
      )
      return payload.run
    },

    async listAutomationRunners(_orgId: string): Promise<AutomationExecutionTargetList | null> {
      return localAutomationRequest<AutomationExecutionTargetList>("/local-automations/runners")
    },

    async listOrgLlmProviders(_orgId: string) {
      return []
    },

    async listSharedAutomations(_orgId: string): Promise<SharedAutomationList> {
      return { items: [], nextCursor: null }
    },
  }

  return adapter as unknown as DenClient
}

let cachedLocalClient: DenClient | null = null

export function getLocalAutomationsClient(): DenClient {
  if (!cachedLocalClient) {
    cachedLocalClient = createLocalAutomationsClient()
  }
  return cachedLocalClient
}
