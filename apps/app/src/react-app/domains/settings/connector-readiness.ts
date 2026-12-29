import type { DenExternalMcpConnection } from "../../../app/lib/den";
import { providerSetupProblem } from "../connections/connection-sign-in-problem";

export type RecordedConnectorState = "Set up" | "Change setting" | "Sign in" | "Checking…" | "Ready" | "Couldn't verify" | "Not checked";

const RECORDED_CONNECTOR_STATE_LABELS: Record<RecordedConnectorState, string> = {
  "Set up": "去设置",
  "Change setting": "更改设置",
  "Sign in": "登录",
  "Checking…": "检查中…",
  "Ready": "已就绪",
  "Couldn't verify": "无法验证",
  "Not checked": "未检查",
};

export function recordedConnectorStateLabel(state: RecordedConnectorState): string {
  return RECORDED_CONNECTOR_STATE_LABELS[state];
}

export type RecordedConnectorView = {
  checking?: boolean;
};

type Readiness = NonNullable<DenExternalMcpConnection["readiness"]>;

function signInFailure(readiness: Readiness | null | undefined) {
  return readiness?.status === "could_not_verify" && (readiness.failure === "sign_in_rejected" || readiness.failure === "sign_in_required");
}

export function recordedConnectorState(connection: DenExternalMcpConnection, view: RecordedConnectorView = {}): RecordedConnectorState | null {
  const readiness = connection.readiness;
  if (readiness === undefined) return null;
  if (connection.setupRequired || connection.issuerReviewRequired || (connection.credentialMode === "shared" && !connection.connected)) return "Set up";
  if (providerSetupProblem(connection)) return "Change setting";
  if (connection.needsReconnect) return "Sign in";
  if (view.checking) return "Checking…";
  if (readiness?.status === "ready") return "Ready";
  if (signInFailure(readiness)) return "Sign in";
  if (connection.credentialMode === "per_member" && !connection.connectedForMe) return "Sign in";
  return readiness ? "Couldn't verify" : "Not checked";
}

function formatTime(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
}

export function recordedConnectorNote(connection: DenExternalMcpConnection, view: RecordedConnectorView = {}) {
  const state = recordedConnectorState(connection, view);
  const readiness = connection.readiness;
  if (state === "Change setting") return providerSetupProblem(connection)?.reason ?? "";
  if (state === "Checking…") return "正在检查是否可连接以及是否可读取其工具。";
  if (state === "Not checked") return "尚未检查。";
  if (state === "Ready" && readiness) return `上次检查：${formatTime(readiness.checkedAt)}`;
  if ((state === "Couldn't verify" || (state === "Sign in" && signInFailure(readiness))) && readiness) {
    const reason = readiness.reason ?? "上次检查未通过。";
    return readiness.lastSuccessfulAt ? `${reason} 上次就绪：${formatTime(readiness.lastSuccessfulAt)}。` : reason;
  }
  if (state === "Sign in") return connection.credentialMode === "per_member" ? "请登录以使用并检查此连接。" : "需要管理员重新连接此连接。";
  if (state === "Set up") return "需要管理员完成此设置。";
  return "";
}
