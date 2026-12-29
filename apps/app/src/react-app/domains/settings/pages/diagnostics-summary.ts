import { t } from "@/i18n";
import type { OpenworkCloudMcpHealth } from "@/app/lib/openwork-server";
import { cloudMcpDisplaySummary } from "@/react-app/domains/connections/cloud-mcp-reconciler";

export type DiagnosticsSummary = {
  tone: "ready" | "warning" | "neutral" | "error";
  label: string;
  detail: string;
};

export function summarizeDiagnostics(input: {
  checking: boolean;
  canCheck: boolean;
  signedIn: boolean;
  orgSelected: boolean;
  health: OpenworkCloudMcpHealth | null;
}): DiagnosticsSummary {
  if (input.checking && !input.health) {
    return { tone: "neutral", label: "检查中", detail: "正在检查已连接的工具。" };
  }
  if (!input.signedIn) {
    return { tone: "neutral", label: "未登录", detail: t("den.organization_tools_signin") };
  }
  if (!input.orgSelected) {
    return { tone: "neutral", label: "未选择组织", detail: "请选择一个组织以使用已连接的工具。" };
  }
  if (!input.health) {
    return {
      tone: "neutral",
      label: "未检查",
      detail: input.canCheck
        ? "检查你已连接的工具是否正常工作。"
        : "此工作区连接后将自动运行检查。",
    };
  }
  const summary = cloudMcpDisplaySummary({
    signedIn: true,
    orgSelected: true,
    connecting: false,
    health: input.health,
  });
  if (summary.status === "ready") {
    return { tone: "ready", label: "运行正常", detail: "你已连接的工具已就绪，可正常使用。" };
  }
  if (summary.status === "disabled") {
    return { tone: "neutral", label: "已关闭", detail: "此工作区已关闭已连接的工具。" };
  }
  return {
    tone: "error",
    label: "需要处理",
    detail: `${summary.stageLabel}。请复制报告并发送给 OpenWork 支持团队。`,
  };
}

export function diagnosticsVersionLine(input: {
  appVersion: string | null;
  health: OpenworkCloudMcpHealth | null;
}): string | null {
  const parts: string[] = [];
  const reported = input.health?.compatibility?.openwork.app?.version;
  const app = input.appVersion?.trim() || (typeof reported === "string" ? reported.trim() : "");
  if (app) parts.push(`OpenWork ${app.startsWith("v") ? app : `v${app}`}`);
  const engine = input.health?.compatibility?.opencode.actualVersion?.trim();
  if (engine) parts.push(`OpenCode ${engine}`);
  return parts.length > 0 ? parts.join(", ") : null;
}
