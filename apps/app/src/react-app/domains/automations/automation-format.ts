import { formatAutomationSchedule } from "@openwork/types/automation-schedule";
import type { AutomationRun, AutomationRunEvent } from "@openwork/types/automations";
import { denYourConnectionUrl } from "@/app/lib/den-dashboard-links";

type RunReceiptState = Pick<AutomationRun, "status" | "error" | "attemptCount" | "startedAt">;

export function automationAttentionHint(items: readonly { automation: { state: string; name: string; needsAttentionReason?: { message: string } | null } }[]): string | undefined {
  const blocked = items.filter(({ automation }) => automation.state === "needs_attention");
  if (blocked.length === 0) return undefined;
  if (blocked.length > 1) return `${blocked.length} 个自动化任务需要处理`;
  const { name, needsAttentionReason } = blocked[0].automation;
  return `${name}：${needsAttentionReason?.message.trim() || "需要处理"}`;
}

type RunNotice = {
  variant: "default" | "destructive";
  title: string;
  message: string;
};

export function isMissedAutomationRun(run: RunReceiptState): boolean {
  return run.status === "skipped" && run.error?.code === "runner_unavailable" && run.attemptCount === 0 && run.startedAt == null;
}

export function automationRunNotice(run: RunReceiptState): RunNotice | null {
  if (!run.error) return null;
  if (run.status === "skipped" && run.error.code === "runner_unavailable") {
    if (isMissedAutomationRun(run)) {
      return {
        variant: "default",
        title: "错过运行",
        message: `本次运行未启动。${run.error.message.trim() || "桌面端执行器不可用。"}请保持 OpenWork 开启并登录，并确保电脑处于唤醒且联网状态以便后续运行。`,
      };
    }
    return {
      variant: "destructive",
      title: "运行已中断",
      message: `此运行已记录执行尝试或启动。记录原因：${run.error.message}`,
    };
  }
  if (run.error.code === "connection_action_required") {
    return { variant: "destructive", title: "需要连接", message: run.error.message };
  }
  return {
    variant: "destructive",
    title: run.status === "failed" && run.error.code === "lease_lost" ? "运行已中断" : run.error.code,
    message: run.error.message,
  };
}

const RUN_STATUS_LABELS: Record<RunReceiptState["status"], string> = {
  succeeded: "已完成",
  failed: "失败",
  cancelled: "已取消",
  skipped: "已跳过",
  queued: "排队中",
  claimed: "已领取",
  running: "运行中",
};

export function runStatusLabel(run: RunReceiptState) {
  const notice = automationRunNotice(run);
  if (notice && ((run.status === "skipped" && run.error?.code === "runner_unavailable")
    || (run.status === "failed" && run.error?.code === "lease_lost")
    || run.error?.code === "connection_action_required")) {
    return notice.title;
  }
  if (run.status === "skipped" && (run.error?.code === "model_access_lost" || run.error?.code === "provider_unavailable")) {
    return "已跳过 — 模型不可用";
  }
  return RUN_STATUS_LABELS[run.status] ?? String(run.status).replaceAll("_", " ");
}

export function automationRunConnectionFix(
  run: Pick<AutomationRun, "error">,
  events: readonly Pick<AutomationRunEvent, "type" | "payload">[],
  denBaseUrl: string,
): { label: string; url: string } | null {
  if (run.error?.code !== "connection_action_required") return null;
  const warning = [...events].reverse().find((event) => event.type === "warning" && event.payload.code === "connection_action_required");
  const { connectionId, connectionName, state } = warning?.payload ?? {};
  if (typeof connectionId !== "string" || typeof connectionName !== "string") return null;
  const url = denYourConnectionUrl(denBaseUrl, connectionId);
  return url ? { label: `${state === "needs_connection" ? "连接" : "重新连接"} ${connectionName}`, url } : null;
}

export function formatAutomationTime(value: number | null | undefined) {
  return typeof value === "number" ? new Date(value).toLocaleString() : "—";
}

export { formatAutomationSchedule };
