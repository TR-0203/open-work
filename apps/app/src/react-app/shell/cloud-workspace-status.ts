import type { DenCloudInstance, DenCloudInstanceUpdateDeferral, DenCloudStartupFailure } from "@/app/lib/den";

export function cloudWorkspaceFailureLogFields(failure: DenCloudStartupFailure) {
  return {
    failure_code: failure.code,
    failure_stage: failure.stage,
    failure_reference: failure.reference,
    failure_occurred_at: failure.occurredAt,
  };
}

export type CloudWorkspacePillVariant =
  | "ready"
  | "stale"
  | "waking"
  | "provisioning"
  | "updating"
  | "access-required"
  | "unavailable"
  | "failed";

export type CloudWorkspaceViewModel = {
  variant: CloudWorkspacePillVariant;
  label: string;
  tone: "neutral" | "amber";
  statusLine: string;
  computerLine: string | null;
  versionLine: string;
  latestLine: string;
  backupsLine: string;
  updateAvailable: boolean;
  showUpdate: boolean;
  showRetry: boolean;
  pollMs: number | null;
};

export type CloudWorkspaceMainContentDecision = "takeover" | "error" | "content";

export const CLOUD_WORKSPACE_SLOW_BOOT_MS = 45_000;

export function cloudWorkspaceBootIsSlow(elapsedMs: number): boolean {
  return elapsedMs >= CLOUD_WORKSPACE_SLOW_BOOT_MS;
}

export function formatCloudWorkspaceElapsed(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  if (totalSeconds < 60) return `已用时 ${totalSeconds} 秒`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `已用时 ${minutes} 分 ${seconds.toString().padStart(2, "0")} 秒`;
}

export function cloudWorkspaceTakeoverCopy(input: {
  variant: CloudWorkspacePillVariant;
  slow: boolean;
  connecting?: boolean;
  checking?: boolean;
}): { title: string; body: string } {
  if (input.variant === "access-required") {
    return {
      title: "OpenWork Web 需要有效订阅",
      body: "你的组织尚未拥有有效的 OpenWork Web 订阅或赠送权限。请在 Den 中获取 OpenWork Web 以启动云端工作区。",
    };
  }
  if (input.variant === "failed") {
    return {
      title: "工作区需要注意",
      body: "无法启动沙箱。请重试，或退出登录后重新连接。",
    };
  }
  if (input.variant === "unavailable") {
    return {
      title: "无法检查你的工作区",
      body: "OpenWork Cloud 暂无响应。你的沙箱可能仍在运行，请再次检查。",
    };
  }
  if (input.slow) {
    return {
      title: "云端工作区启动耗时超出预期",
      body: "耗时比平时更长。你可以继续等待或再次检查。",
    };
  }
  if (input.checking) return { title: "正在检查云端工作区…", body: "" };
  if (input.connecting) return { title: "正在连接到你的工作区…", body: "" };
  if (input.variant === "provisioning") {
    return {
      title: "正在创建你的云端工作区…",
      body: "",
    };
  }
  if (input.variant === "updating") {
    return {
      title: "正在更新你的云端工作区…",
      body: "",
    };
  }
  return {
    title: "正在启动你的云端工作区…",
    body: "",
  };
}

export function formatCloudWorkspaceVersion(version: string | null): string | null {
  const trimmed = version?.trim() ?? "";
  if (!trimmed) return null;
  const openworkPrefix = "openwork-";
  if (!trimmed.toLowerCase().startsWith(openworkPrefix)) return trimmed;
  const withoutPrefix = trimmed.slice(openworkPrefix.length);
  return withoutPrefix.toLowerCase().startsWith("v") ? withoutPrefix : `v${withoutPrefix}`;
}

export function cloudWorkspaceUpdateAvailable(instance: DenCloudInstance | null): boolean {
  if (!instance?.latestVersion) return false;
  return instance.imageVersion === null || instance.imageVersion !== instance.latestVersion;
}

export const CLOUD_AUTO_UPDATE_HIDDEN_MS = 5 * 60_000;
export const CLOUD_AUTO_UPDATE_INPUT_IDLE_MS = 10 * 60_000;
export const CLOUD_AUTO_UPDATE_DEFERRED_RETRY_MS = 5 * 60_000;

export function isUserAway(input: {
  hiddenSinceMs: number | null;
  lastInputAtMs: number;
  nowMs: number;
  hiddenMs?: number;
  idleMs?: number;
}): boolean {
  const hiddenMs = input.hiddenMs ?? CLOUD_AUTO_UPDATE_HIDDEN_MS;
  const idleMs = input.idleMs ?? CLOUD_AUTO_UPDATE_INPUT_IDLE_MS;
  if (input.hiddenSinceMs !== null && input.nowMs - input.hiddenSinceMs >= hiddenMs) return true;
  return input.nowMs - input.lastInputAtMs >= idleMs;
}

export function shouldAutoUpdateCloudWorkspace(input: {
  gatewayMode: boolean;
  visible: boolean;
  away: boolean;
  status: "provisioning" | "waking" | "ready" | "failed" | null;
  updateAvailable: boolean;
  updating: boolean;
  requestFailed: boolean;
  hasActiveRun: boolean;
  latestVersion: string | null;
  lastAttemptedVersion: string | null;
  nowMs?: number;
  retryNotBeforeMs?: number | null;
}): boolean {
  return input.gatewayMode
    && input.visible
    && input.away
    && input.status === "ready"
    && input.updateAvailable
    && !input.updating
    && !input.requestFailed
    && !input.hasActiveRun
    && input.latestVersion !== null
    && input.latestVersion !== input.lastAttemptedVersion
    && (input.retryNotBeforeMs == null || (input.nowMs ?? Date.now()) >= input.retryNotBeforeMs);
}

export function cloudWorkspaceUpdateDeferredLine(deferral: DenCloudInstanceUpdateDeferral): string {
  return deferral === "busy"
    ? "更新已就绪 · 将在当前任务完成后应用"
    : "更新已就绪 · 暂无法确认工作区是否空闲，稍后将重试";
}

export function cloudWorkspaceStatusHasReadyContent(variant: CloudWorkspacePillVariant): boolean {
  return variant === "ready" || variant === "stale";
}

export function shouldSuppressBootOverlayForGateway(input: {
  gatewayMode: boolean;
  signedIn: boolean;
  variant: CloudWorkspacePillVariant;
}): boolean {
  return input.gatewayMode && input.signedIn;
}

export function shouldShowCloudWorkspaceStatusPill(input: {
  variant: CloudWorkspacePillVariant;
  hasInstance: boolean;
  requestFailed: boolean;
}): boolean {
  if (!input.hasInstance && !input.requestFailed) return false;
  return input.variant === "waking"
    || input.variant === "provisioning"
    || input.variant === "unavailable"
    || input.variant === "failed";
}

export function mapCloudWorkspaceMainContentDecision(input: {
  status: CloudWorkspacePillVariant;
  hasWorkspaces: boolean;
  gatewayMode: boolean;
  startupPending?: boolean;
}): CloudWorkspaceMainContentDecision {
  if (!input.gatewayMode) return "content";
  if (input.status === "failed" || input.status === "access-required") return "takeover";
  if (input.startupPending) return "takeover";
  if (!cloudWorkspaceStatusHasReadyContent(input.status)) {
    return input.hasWorkspaces ? "content" : "takeover";
  }
  return input.hasWorkspaces ? "content" : "error";
}

export function shouldRefetchCloudWorkspaceOnReadyTransition(input: {
  previousStatus: CloudWorkspacePillVariant | null;
  nextStatus: CloudWorkspacePillVariant;
  gatewayMode: boolean;
}): boolean {
  if (!input.gatewayMode || input.previousStatus === null) return false;
  if (cloudWorkspaceStatusHasReadyContent(input.previousStatus)) return false;
  return cloudWorkspaceStatusHasReadyContent(input.nextStatus);
}

function versionDisplay(instance: DenCloudInstance | null) {
  return formatCloudWorkspaceVersion(instance?.imageVersion ?? null) ?? "旧版工作区";
}

function latestDisplay(instance: DenCloudInstance | null) {
  return formatCloudWorkspaceVersion(instance?.latestVersion ?? null) ?? "不可用";
}

function connectedStatusLine(instance: DenCloudInstance, updateAvailable: boolean) {
  const version = formatCloudWorkspaceVersion(instance.imageVersion) ?? "旧版工作区";
  const latest = formatCloudWorkspaceVersion(instance.latestVersion);
  if (updateAvailable) return latest ? `已连接 · ${version} -> ${latest}` : `已连接 · ${version}`;
  return `已连接 · ${version}（最新）`;
}

function baseLines(instance: DenCloudInstance | null, updateAvailable: boolean) {
  const version = versionDisplay(instance);
  const latest = latestDisplay(instance);
  const latestSuffix = !updateAvailable && instance?.latestVersion ? "（已是最新）" : "";
  const instanceName = instance?.instanceName?.trim() ?? "";
  return {
    computerLine: instanceName ? `计算机：${instanceName}` : null,
    versionLine: `版本：${version}`,
    latestLine: `最新版本：${latest}${latestSuffix}`,
    backupsLine: "已开启备份",
  };
}

export function mapCloudWorkspaceState(input: {
  instance: DenCloudInstance | null;
  updating: boolean;
  accessRequired: boolean;
  requestFailed?: boolean;
  updateDeferred?: DenCloudInstanceUpdateDeferral | null;
}): CloudWorkspaceViewModel {
  const updateAvailable = cloudWorkspaceUpdateAvailable(input.instance);
  const lines = baseLines(input.instance, updateAvailable);

  if (input.accessRequired) {
    return {
      variant: "access-required",
      label: "需要 OpenWork Web 订阅",
      tone: "amber",
      statusLine: "需要 OpenWork Web 订阅",
      ...lines,
      updateAvailable,
      showUpdate: false,
      showRetry: true,
      pollMs: null,
    };
  }

  if (input.requestFailed) {
    return {
      variant: "unavailable",
      label: "无法检查工作区",
      tone: "amber",
      statusLine: "无法检查工作区状态",
      ...lines,
      updateAvailable,
      showUpdate: false,
      showRetry: true,
      pollMs: 5_000,
    };
  }

  if (input.instance?.status === "failed") {
    return {
      variant: "failed",
      label: "工作区需要注意",
      tone: "amber",
      statusLine: "工作区需要注意",
      ...lines,
      updateAvailable,
      showUpdate: false,
      showRetry: true,
      pollMs: 5_000,
    };
  }

  if (input.updating) {
    return {
      variant: "updating",
      label: "正在更新你的工作区…",
      tone: "neutral",
      statusLine: "正在更新你的工作区…",
      ...lines,
      updateAvailable,
      showUpdate: false,
      showRetry: false,
      pollMs: 5_000,
    };
  }

  if (!input.instance || input.instance.status === "waking") {
    return {
      variant: "waking",
      label: "正在唤醒你的工作区…",
      tone: "neutral",
      statusLine: "正在唤醒你的工作区…",
      ...lines,
      updateAvailable,
      showUpdate: false,
      showRetry: false,
      pollMs: 5_000,
    };
  }

  if (input.instance.status === "provisioning") {
    return {
      variant: "provisioning",
      label: "正在配置你的工作区…",
      tone: "neutral",
      statusLine: "正在配置你的工作区…",
      ...lines,
      updateAvailable,
      showUpdate: false,
      showRetry: false,
      pollMs: 5_000,
    };
  }

  if (updateAvailable) {
    return {
      variant: "stale",
      label: "有可用更新",
      tone: "neutral",
      statusLine: input.updateDeferred
        ? cloudWorkspaceUpdateDeferredLine(input.updateDeferred)
        : connectedStatusLine(input.instance, true),
      ...lines,
      updateAvailable,
      showUpdate: true,
      showRetry: false,
      pollMs: 60_000,
    };
  }

  const version = formatCloudWorkspaceVersion(input.instance.imageVersion) ?? formatCloudWorkspaceVersion(input.instance.latestVersion);
  return {
    variant: "ready",
    label: version ? `Cloud · ${version}` : "Cloud",
    tone: "neutral",
    statusLine: connectedStatusLine(input.instance, false),
    ...lines,
    updateAvailable,
    showUpdate: false,
    showRetry: false,
    pollMs: 60_000,
  };
}
