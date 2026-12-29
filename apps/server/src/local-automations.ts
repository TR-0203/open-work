import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { createOpencodeClient } from "@opencode-ai/sdk/v2/client";
import type {
  Automation,
  AutomationDetail,
  AutomationExecutionTargetList,
  AutomationList,
  AutomationModel,
  AutomationRevision,
  AutomationRun,
  AutomationRunRange,
  AutomationRunReceipt,
  AutomationRunTrigger,
  AutomationSchedule,
} from "@openwork/types/automations";
import { nextAutomationOccurrence } from "@openwork/types/automation-schedule";
import { ApiError } from "./errors.js";
import type { ServerConfig, WorkspaceInfo } from "./types.js";
import { addRoute, type Route } from "./routes/registry.js";

const LOCAL_ORG_ID = "local";
const LOCAL_MEMBER_ID = "local-owner";
const DEFAULT_MAX_RUNTIME_MS = 15 * 60 * 1_000;
const SCHEDULER_TICK_MS = 15_000;
const MAX_STORED_RUNS_PER_AUTOMATION = 100;

type LocalAutomationsStoreData = {
  version: 1;
  automations: Record<string, Automation>;
  revisions: Record<string, AutomationRevision>;
  runs: Record<string, AutomationRun>;
};

type EngineV2Like = {
  connection(): { url: string; username: string; password: string } | undefined;
  ensureWorkspaceReady(directory: string): Promise<void>;
};

type WorkspaceOpencodeClient = ReturnType<typeof createOpencodeClient>;

export interface RegisterLocalAutomationRoutesOptions {
  routes: Route[];
  config: ServerConfig;
  jsonResponse: (data: unknown, status?: number) => Response;
  readJsonBody: (request: Request) => Promise<Record<string, unknown>>;
  engineV2Preview?: EngineV2Like;
  createWorkspaceOpencodeClient: (config: ServerConfig, workspace: WorkspaceInfo) => WorkspaceOpencodeClient;
}

function defaultStorePath(): string {
  return join(homedir(), ".openwork", "local-automations.json");
}

function emptyStore(): LocalAutomationsStoreData {
  return { version: 1, automations: {}, revisions: {}, runs: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function computeDigest(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32);
}

function computeNextDueAt(schedule: AutomationSchedule, state: Automation["state"], fromMs: number): number | null {
  if (state !== "active") return null;
  try {
    return nextAutomationOccurrence(schedule, fromMs);
  } catch {
    return null;
  }
}

function emptyUsage() {
  return { inputTokens: null, outputTokens: null, costMicros: null };
}

function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
}

function extractTextFromV2Messages(rows: unknown[]): string | null {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (!isRecord(row)) continue;
    const role = typeof row.role === "string"
      ? row.role
      : isRecord(row.info) && typeof row.info.role === "string"
        ? row.info.role
        : "";
    if (role !== "assistant") continue;
    const parts = Array.isArray(row.parts) ? row.parts : [];
    const texts: string[] = [];
    for (const part of parts) {
      if (isRecord(part) && part.type === "text" && typeof part.text === "string" && part.text.trim()) {
        texts.push(part.text.trim());
      }
    }
    if (texts.length > 0) return texts.join("\n\n").slice(0, 4000);
  }
  return null;
}

function normalizeModel(raw: unknown): AutomationModel {
  if (isRecord(raw) && typeof raw.providerId === "string" && typeof raw.modelId === "string") {
    return {
      providerId: raw.providerId.trim() || "aihub",
      modelId: raw.modelId.trim() || "default",
      variant: typeof raw.variant === "string" && raw.variant.trim() ? raw.variant.trim() : null,
    };
  }
  return { providerId: "aihub", modelId: "default", variant: null };
}

function extractActionInstructionsAndModel(body: Record<string, unknown>, fallback?: AutomationRevision) {
  const action = isRecord(body.action) ? body.action : null;
  const instructions = typeof body.instructions === "string" && body.instructions.trim()
    ? body.instructions.trim()
    : action && typeof action.instructions === "string" && action.instructions.trim()
      ? action.instructions.trim()
      : fallback?.instructions ?? "";
  const model = body.model !== undefined
    ? normalizeModel(body.model)
    : action && action.model !== undefined
      ? normalizeModel(action.model)
      : fallback?.model ?? { providerId: "aihub", modelId: "default", variant: null };
  return { instructions, model };
}

export function registerLocalAutomationRoutes(options: RegisterLocalAutomationRoutesOptions): () => void {
  const { routes, config, jsonResponse, readJsonBody, engineV2Preview, createWorkspaceOpencodeClient } = options;
  const filePath = defaultStorePath();
  let cache: LocalAutomationsStoreData | null = null;
  let saveChain = Promise.resolve();
  const runningByAutomation = new Set<string>();
  const activeRunAbort = new Map<string, AbortController>();

  async function loadStore(): Promise<LocalAutomationsStoreData> {
    if (cache) return cache;
    try {
      const raw = await readFile(filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<LocalAutomationsStoreData>;
      cache = {
        version: 1,
        automations: isRecord(parsed.automations) ? (parsed.automations as Record<string, Automation>) : {},
        revisions: isRecord(parsed.revisions) ? (parsed.revisions as Record<string, AutomationRevision>) : {},
        runs: isRecord(parsed.runs) ? (parsed.runs as Record<string, AutomationRun>) : {},
      };
      // Recover any runs left in running/queued state after app restart
      const now = Date.now();
      let changed = false;
      for (const run of Object.values(cache.runs)) {
        if (run.status === "running" || run.status === "queued" || run.status === "claimed") {
          run.status = "failed";
          run.finishedAt = now;
          run.updatedAt = now;
          run.error = { code: "execution_failed", message: "应用重启，上次运行已中断。", retryable: true };
          changed = true;
        }
      }
      if (changed) void persistStore(cache);
    } catch {
      cache = emptyStore();
    }
    return cache;
  }

  function persistStore(data: LocalAutomationsStoreData): Promise<void> {
    const snapshot = JSON.stringify(data, null, 2);
    saveChain = saveChain.then(async () => {
      await mkdir(dirname(filePath), { recursive: true });
      const tmp = `${filePath}.${process.pid}.tmp`;
      await writeFile(tmp, snapshot, "utf8");
      await rename(tmp, filePath);
    }).catch(() => undefined);
    return saveChain;
  }

  function runsForAutomation(data: LocalAutomationsStoreData, automationId: string): AutomationRun[] {
    return Object.values(data.runs)
      .filter((run) => run.automationId === automationId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  function pruneOldRuns(data: LocalAutomationsStoreData, automationId: string) {
    const all = runsForAutomation(data, automationId);
    for (const stale of all.slice(MAX_STORED_RUNS_PER_AUTOMATION)) {
      delete data.runs[stale.id];
    }
  }

  function buildDetail(data: LocalAutomationsStoreData, automationId: string): AutomationDetail {
    const automation = data.automations[automationId];
    if (!automation) throw new ApiError(404, "not_found", "未找到该定时任务。");
    const revision = data.revisions[automation.currentRevisionId];
    if (!revision) throw new ApiError(404, "not_found", "未找到该定时任务的版本信息。");
    const runs = runsForAutomation(data, automationId);
    return {
      automation,
      revision,
      latestRun: runs[0] ?? null,
    };
  }

  function pickWorkspace(workspaceId?: string | null): WorkspaceInfo | null {
    if (workspaceId) {
      const exact = config.workspaces.find((ws) => ws.id === workspaceId);
      if (exact) return exact;
    }
    return config.workspaces.find((ws) => ws.workspaceType === "local") ?? config.workspaces[0] ?? null;
  }

  async function executeRunInEngine(
    workspace: WorkspaceInfo,
    automation: Automation,
    revision: AutomationRevision,
    run: AutomationRun,
    signal: AbortSignal,
  ): Promise<{ sessionId: string | null; summary: string | null }> {
    const title = `Automation: ${automation.name}`;
    const hasExplicitModel = Boolean(
      revision.model.providerId
      && revision.model.modelId
      && revision.model.modelId !== "default"
      && revision.model.providerId !== "openwork-cloud"
      && revision.model.providerId !== "openwork-auto",
    );
    const v2Conn = engineV2Preview?.connection();

    if (v2Conn) {
      await engineV2Preview!.ensureWorkspaceReady(workspace.path).catch(() => undefined);
      const baseHeaders: Record<string, string> = {
        Authorization: basicAuthHeader(v2Conn.username, v2Conn.password),
        "Content-Type": "application/json",
        "x-opencode-directory": encodeURIComponent(workspace.path),
      };
      const baseUrl = v2Conn.url.replace(/\/+$/, "");

      const createRes = await fetch(`${baseUrl}/api/session`, {
        method: "POST",
        headers: baseHeaders,
        body: JSON.stringify({
          title,
          ...(hasExplicitModel
            ? { model: { providerID: revision.model.providerId, id: revision.model.modelId } }
            : {}),
        }),
        signal,
      });
      if (!createRes.ok) {
        const text = await createRes.text().catch(() => "");
        throw new Error(`创建 OpenCode 会话失败（HTTP ${createRes.status}）：${text.slice(0, 200)}`);
      }
      const created = (await createRes.json()) as { data?: { id?: string } };
      const sessionId = created?.data?.id;
      if (!sessionId) throw new Error("OpenCode 未返回有效的会话 ID。");

      run.executionThread = {
        id: `thr_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
        threadKind: "automation",
        executionLocation: "desktop",
        automationId: automation.id,
        automationRunId: run.id,
        engineKind: "opencode2",
        nativeThreadId: sessionId,
        workspaceId: workspace.id,
      };
      run.updatedAt = Date.now();
      if (cache) await persistStore(cache);

      if (hasExplicitModel) {
        await fetch(`${baseUrl}/api/session/${encodeURIComponent(sessionId)}/model`, {
          method: "POST",
          headers: baseHeaders,
          body: JSON.stringify({
            model: {
              providerID: revision.model.providerId,
              id: revision.model.modelId,
              ...(revision.model.variant ? { variant: revision.model.variant } : {}),
            },
          }),
          signal,
        }).catch(() => undefined);
      }

      const promptRes = await fetch(`${baseUrl}/api/session/${encodeURIComponent(sessionId)}/prompt`, {
        method: "POST",
        headers: baseHeaders,
        body: JSON.stringify({ text: revision.instructions }),
        signal,
      });
      if (!promptRes.ok) {
        const text = await promptRes.text().catch(() => "");
        throw new Error(`发送任务指令失败（HTTP ${promptRes.status}）：${text.slice(0, 200)}`);
      }

      const deadline = Date.now() + revision.maximumRuntimeMs;
      let sawRunning = false;
      while (Date.now() < deadline) {
        if (signal.aborted) throw new Error("任务已取消。");
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 2_000));
        const activeRes = await fetch(`${baseUrl}/api/session/active`, {
          method: "GET",
          headers: baseHeaders,
          signal,
        }).catch(() => null);
        if (activeRes?.ok) {
          const activeJson = (await activeRes.json()) as { data?: Record<string, { type?: string }> };
          const running = activeJson?.data?.[sessionId]?.type === "running";
          if (running) {
            sawRunning = true;
            run.heartbeatAt = Date.now();
            continue;
          }
          if (sawRunning) break;
        }
        // Check if an assistant message already arrived
        const msgRes = await fetch(`${baseUrl}/api/session/${encodeURIComponent(sessionId)}/message?limit=20`, {
          method: "GET",
          headers: baseHeaders,
          signal,
        }).catch(() => null);
        if (msgRes?.ok) {
          const msgJson = (await msgRes.json()) as { data?: unknown[] };
          const summary = extractTextFromV2Messages(Array.isArray(msgJson?.data) ? msgJson.data : []);
          if (summary) return { sessionId, summary };
        }
      }

      const finalMsgRes = await fetch(`${baseUrl}/api/session/${encodeURIComponent(sessionId)}/message?limit=50`, {
        method: "GET",
        headers: baseHeaders,
        signal,
      }).catch(() => null);
      let summary: string | null = null;
      if (finalMsgRes?.ok) {
        const msgJson = (await finalMsgRes.json()) as { data?: unknown[] };
        summary = extractTextFromV2Messages(Array.isArray(msgJson?.data) ? msgJson.data : []);
      }
      return { sessionId, summary: summary ?? "任务已在本地会话执行完成。" };
    }

    // Fallback to v1 OpenCode client
    const client = createWorkspaceOpencodeClient(config, workspace);
    const created = await client.session.create({ title }, { signal });
    const sessionId = created.data?.id ?? null;
    if (!sessionId) throw new Error("OpenCode v1 未返回有效的会话 ID。");

    run.executionThread = {
      id: `thr_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
      threadKind: "automation",
      executionLocation: "desktop",
      automationId: automation.id,
      automationRunId: run.id,
      engineKind: "opencode",
      nativeThreadId: sessionId,
      workspaceId: workspace.id,
    };
    run.updatedAt = Date.now();
    if (cache) await persistStore(cache);

    await client.session.promptAsync({
      sessionID: sessionId,
      parts: [{ type: "text", text: revision.instructions }],
      ...(hasExplicitModel
        ? { model: { providerID: revision.model.providerId, modelID: revision.model.modelId } }
        : {}),
      ...(revision.model.variant ? { variant: revision.model.variant } : {}),
    }, { signal });

    const deadline = Date.now() + revision.maximumRuntimeMs;
    while (Date.now() < deadline) {
      if (signal.aborted) throw new Error("任务已取消。");
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 2_000));
      const statusRes = await client.session.status(undefined, { signal }).catch(() => null);
      const sessionStatus = statusRes?.data?.[sessionId];
      if (sessionStatus && sessionStatus.type === "idle") break;
      run.heartbeatAt = Date.now();
    }

    const msgRes = await client.session.messages({ sessionID: sessionId }, { signal }).catch(() => null);
    const summary = extractTextFromV2Messages(Array.isArray(msgRes?.data) ? msgRes.data : []);
    return { sessionId, summary: summary ?? "任务已在本地会话执行完成。" };
  }

  async function startRun(
    data: LocalAutomationsStoreData,
    automationId: string,
    trigger: AutomationRunTrigger,
    scheduledFor: number | null,
  ): Promise<AutomationRun> {
    const detail = buildDetail(data, automationId);
    const { automation, revision } = detail;
    const now = Date.now();
    const runId = `run_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const run: AutomationRun = {
      id: runId,
      automationId: automation.id,
      revisionId: revision.id,
      trigger,
      scheduledFor,
      idempotencyKey: `${automation.id}:${trigger}:${scheduledFor ?? now}:${runId}`,
      status: "running",
      leaseOwner: "local-desktop",
      leaseExpiresAt: now + revision.maximumRuntimeMs,
      heartbeatAt: now,
      attemptCount: 1,
      executionTarget: "desktop",
      executionThread: null,
      providerId: revision.model.providerId,
      modelId: revision.model.modelId,
      modelVariant: revision.model.variant ?? null,
      startedAt: now,
      finishedAt: null,
      error: null,
      resultSummary: null,
      usage: emptyUsage(),
      createdAt: now,
      updatedAt: now,
    };

    data.runs[runId] = run;
    automation.latestRunAt = now;
    automation.updatedAt = now;
    if (trigger === "scheduled") {
      automation.nextDueAt = computeNextDueAt(revision.schedule, automation.state, now + 1_000);
    }
    pruneOldRuns(data, automation.id);
    await persistStore(data);

    const workspace = pickWorkspace(revision.workspaceId);
    if (!workspace) {
      run.status = "failed";
      run.finishedAt = Date.now();
      run.updatedAt = run.finishedAt;
      run.error = { code: "execution_runtime_unavailable", message: "未找到可用的本地工作区。", retryable: true };
      await persistStore(data);
      return run;
    }

    const controller = new AbortController();
    activeRunAbort.set(runId, controller);
    runningByAutomation.add(automation.id);

    void executeRunInEngine(workspace, automation, revision, run, controller.signal)
      .then(async ({ summary }) => {
        if (run.status === "cancelled") return;
        const doneAt = Date.now();
        run.status = "succeeded";
        run.finishedAt = doneAt;
        run.updatedAt = doneAt;
        run.resultSummary = summary;
        automation.latestSuccessfulRunId = run.id;
        automation.needsAttentionReason = null;
        automation.updatedAt = doneAt;
        await persistStore(data);
      })
      .catch(async (err) => {
        if (run.status === "cancelled") return;
        const failAt = Date.now();
        run.status = controller.signal.aborted ? "cancelled" : "failed";
        run.finishedAt = failAt;
        run.updatedAt = failAt;
        run.error = {
          code: controller.signal.aborted ? "cancelled" : "execution_failed",
          message: err instanceof Error ? err.message : String(err),
          retryable: !controller.signal.aborted,
        };
        automation.updatedAt = failAt;
        await persistStore(data);
      })
      .finally(() => {
        activeRunAbort.delete(runId);
        runningByAutomation.delete(automation.id);
      });

    return run;
  }

  // Background scheduler tick
  const timer = setInterval(() => {
    void (async () => {
      const data = await loadStore();
      const now = Date.now();
      for (const automation of Object.values(data.automations)) {
        if (automation.state !== "active") continue;
        if (runningByAutomation.has(automation.id)) continue;
        const revision = data.revisions[automation.currentRevisionId];
        if (!revision) continue;
        if (automation.nextDueAt === null) {
          automation.nextDueAt = computeNextDueAt(revision.schedule, "active", now);
          if (automation.nextDueAt !== null) void persistStore(data);
          continue;
        }
        if (automation.nextDueAt <= now) {
          const scheduledFor = automation.nextDueAt;
          await startRun(data, automation.id, "scheduled", scheduledFor);
        }
      }
    })().catch(() => undefined);
  }, SCHEDULER_TICK_MS);
  timer.unref?.();

  // Routes
  addRoute(routes, "GET", "/local-automations", "client", async () => {
    const data = await loadStore();
    const items = Object.values(data.automations)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((automation) => buildDetail(data, automation.id));
    const list: AutomationList = { items, nextCursor: null };
    return jsonResponse(list);
  });

  addRoute(routes, "POST", "/local-automations", "client", async (ctx) => {
    const data = await loadStore();
    const body = await readJsonBody(ctx.request);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) throw new ApiError(400, "invalid_payload", "请输入定时任务名称。");
    const { instructions, model } = extractActionInstructionsAndModel(body);
    if (!instructions) throw new ApiError(400, "invalid_payload", "请输入任务指令。");
    const schedule = body.schedule as AutomationSchedule | undefined;
    if (!schedule || !isRecord(schedule)) {
      throw new ApiError(400, "invalid_payload", "请配置有效的执行计划。");
    }

    const now = Date.now();
    const automationId = `aut_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const revisionId = `rev_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const workspaceId = typeof body.workspaceId === "string" && body.workspaceId.trim()
      ? body.workspaceId.trim()
      : pickWorkspace()?.id ?? null;

    const revision: AutomationRevision = {
      id: revisionId,
      automationId,
      version: 1,
      instructions,
      schedule,
      model,
      executionTarget: "desktop",
      workspaceId,
      maximumRuntimeMs: typeof body.maximumRuntimeMs === "number" ? body.maximumRuntimeMs : DEFAULT_MAX_RUNTIME_MS,
      digest: computeDigest({ name, instructions, schedule, model, workspaceId }),
      createdAt: now,
    };

    const automation: Automation = {
      id: automationId,
      organizationId: LOCAL_ORG_ID,
      ownerMemberId: LOCAL_MEMBER_ID,
      name,
      state: "active",
      currentRevisionId: revisionId,
      nextDueAt: computeNextDueAt(schedule, "active", now),
      latestRunAt: null,
      latestSuccessfulRunId: null,
      needsAttentionReason: null,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
    };

    data.automations[automationId] = automation;
    data.revisions[revisionId] = revision;
    await persistStore(data);
    return jsonResponse(buildDetail(data, automationId), 201);
  });

  addRoute(routes, "GET", "/local-automations/runners", "client", async () => {
    const platform = process.platform === "win32" ? "win32" : process.platform === "linux" ? "linux" : "darwin";
    const result: AutomationExecutionTargetList = {
      items: [
        {
          kind: "desktop",
          id: "local-desktop",
          platform,
          appVersion: "1.0.0",
          lastSeenAt: Date.now(),
          connected: true,
        },
        {
          kind: "cloud",
          available: false,
          runtime: null,
          cloudComputer: false,
        },
      ],
    };
    return jsonResponse(result);
  });

  addRoute(routes, "GET", "/local-automations/runs/range", "client", async (ctx) => {
    const data = await loadStore();
    const from = Number(ctx.url.searchParams.get("from") ?? "0");
    const to = Number(ctx.url.searchParams.get("to") ?? String(Date.now() + 86_400_000));
    const items = Object.values(data.runs)
      .filter((run) => {
        const ts = run.scheduledFor ?? run.startedAt ?? run.createdAt;
        return ts >= from && ts < to;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
    const result: AutomationRunRange = { items, nextCursor: null };
    return jsonResponse(result);
  });

  addRoute(routes, "GET", "/local-automations/runs/:runId", "client", async (ctx) => {
    const data = await loadStore();
    const run = data.runs[ctx.params.runId];
    if (!run) throw new ApiError(404, "not_found", "未找到该次运行记录。");
    const automation = data.automations[run.automationId];
    const revision = data.revisions[run.revisionId] ?? (automation ? data.revisions[automation.currentRevisionId] : undefined);
    if (!automation || !revision) throw new ApiError(404, "not_found", "关联的任务不存在。");
    const receipt: AutomationRunReceipt = { run, automation, revision, events: [] };
    return jsonResponse(receipt);
  });

  addRoute(routes, "POST", "/local-automations/runs/:runId/cancel", "client", async (ctx) => {
    const data = await loadStore();
    const run = data.runs[ctx.params.runId];
    if (!run) throw new ApiError(404, "not_found", "未找到该次运行记录。");
    const controller = activeRunAbort.get(run.id);
    if (controller) controller.abort();
    const now = Date.now();
    run.status = "cancelled";
    run.finishedAt = now;
    run.updatedAt = now;
    run.error = { code: "cancelled", message: "已手动取消运行。", retryable: false };
    await persistStore(data);
    return jsonResponse({ run });
  });

  addRoute(routes, "GET", "/local-automations/:id", "client", async (ctx) => {
    const data = await loadStore();
    return jsonResponse(buildDetail(data, ctx.params.id));
  });

  addRoute(routes, "PATCH", "/local-automations/:id", "client", async (ctx) => {
    const data = await loadStore();
    const detail = buildDetail(data, ctx.params.id);
    const body = await readJsonBody(ctx.request);
    const { automation, revision: prev } = detail;
    const now = Date.now();

    const nextName = typeof body.name === "string" && body.name.trim() ? body.name.trim() : automation.name;
    const { instructions, model } = extractActionInstructionsAndModel(body, prev);
    const nextSchedule = (body.schedule && isRecord(body.schedule) ? body.schedule : prev.schedule) as AutomationSchedule;
    const nextWorkspaceId = body.workspaceId !== undefined
      ? (typeof body.workspaceId === "string" && body.workspaceId.trim() ? body.workspaceId.trim() : null)
      : prev.workspaceId ?? null;
    const nextMaxRuntimeMs = typeof body.maximumRuntimeMs === "number" ? body.maximumRuntimeMs : prev.maximumRuntimeMs;

    const revisionId = `rev_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const nextRevision: AutomationRevision = {
      id: revisionId,
      automationId: automation.id,
      version: prev.version + 1,
      instructions,
      schedule: nextSchedule,
      model,
      executionTarget: "desktop",
      workspaceId: nextWorkspaceId,
      maximumRuntimeMs: nextMaxRuntimeMs,
      digest: computeDigest({ nextName, instructions, nextSchedule, model, nextWorkspaceId }),
      createdAt: now,
    };

    automation.name = nextName;
    automation.currentRevisionId = revisionId;
    automation.nextDueAt = computeNextDueAt(nextSchedule, automation.state, now);
    automation.updatedAt = now;
    data.revisions[revisionId] = nextRevision;
    await persistStore(data);
    return jsonResponse(buildDetail(data, automation.id));
  });

  addRoute(routes, "POST", "/local-automations/:id/activate", "client", async (ctx) => {
    const data = await loadStore();
    const { automation, revision } = buildDetail(data, ctx.params.id);
    const now = Date.now();
    automation.state = "active";
    automation.archivedAt = null;
    automation.needsAttentionReason = null;
    automation.nextDueAt = computeNextDueAt(revision.schedule, "active", now);
    automation.updatedAt = now;
    await persistStore(data);
    return jsonResponse(buildDetail(data, automation.id));
  });

  addRoute(routes, "POST", "/local-automations/:id/deactivate", "client", async (ctx) => {
    const data = await loadStore();
    const { automation } = buildDetail(data, ctx.params.id);
    const now = Date.now();
    automation.state = "inactive";
    automation.nextDueAt = null;
    automation.updatedAt = now;
    await persistStore(data);
    return jsonResponse(buildDetail(data, automation.id));
  });

  addRoute(routes, "POST", "/local-automations/:id/archive", "client", async (ctx) => {
    const data = await loadStore();
    const { automation } = buildDetail(data, ctx.params.id);
    const now = Date.now();
    automation.state = "archived";
    automation.archivedAt = now;
    automation.nextDueAt = null;
    automation.updatedAt = now;
    await persistStore(data);
    return jsonResponse(buildDetail(data, automation.id));
  });

  addRoute(routes, "POST", "/local-automations/:id/run", "client", async (ctx) => {
    const data = await loadStore();
    const run = await startRun(data, ctx.params.id, "manual", null);
    return jsonResponse({ run }, 201);
  });

  addRoute(routes, "GET", "/local-automations/:id/runs", "client", async (ctx) => {
    const data = await loadStore();
    buildDetail(data, ctx.params.id);
    const items = runsForAutomation(data, ctx.params.id);
    return jsonResponse({ items, nextCursor: null });
  });

  return () => {
    clearInterval(timer);
    for (const controller of activeRunAbort.values()) controller.abort();
    activeRunAbort.clear();
  };
}
