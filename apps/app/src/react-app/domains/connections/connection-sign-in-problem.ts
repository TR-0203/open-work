import type { DenConnectionReadinessFailure, DenExternalMcpConnection } from "../../../app/lib/den";

const PROVIDER_SETTINGS_PAGES: Record<string, string | null> = {
  "api.slack.com": "打开 Slack 应用设置",
};

export type ProviderSettingsLink = { url: string; label: string };

export function providerSettingsLink(value: unknown, connectionName: string): ProviderSettingsLink | null {
  if (typeof value !== "string" || !value.trim()) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (!Object.hasOwn(PROVIDER_SETTINGS_PAGES, url.hostname)) return null;
  const label = PROVIDER_SETTINGS_PAGES[url.hostname] ?? `打开 ${connectionName.trim() || "服务"}设置`;
  return { url: url.toString(), label };
}

const FALLBACK_REASONS: Partial<Record<DenConnectionReadinessFailure, string>> = {
  provider_setup_required: "此服务需要先修改某项设置才能连接。请联系管理该服务应用的人员检查其设置。",
  sign_in_rejected: "该服务未接受本次登录，请重试。",
  sign_in_required: "登录未完成，请重试。",
};

export type ConnectionSignInProblem = {
  failure: DenConnectionReadinessFailure | null;
  reason: string;
  settings: ProviderSettingsLink | null;
};

type ProblemConnection = Pick<DenExternalMcpConnection, "name" | "readiness">;

function problemFrom(connection: ProblemConnection): ConnectionSignInProblem | null {
  const readiness = connection.readiness;
  if (!readiness || readiness.status !== "could_not_verify") return null;
  const failure = readiness.failure ?? null;
  const reason = readiness.reason?.trim() || (failure ? FALLBACK_REASONS[failure] : undefined) || "上次登录未能建立连接，请重试。";
  return {
    failure,
    reason,
    settings: failure === "provider_setup_required" ? providerSettingsLink(readiness.providerSettingsUrl, connection.name) : null,
  };
}

export function providerSetupProblem(connection: ProblemConnection): ConnectionSignInProblem | null {
  const problem = problemFrom(connection);
  return problem?.failure === "provider_setup_required" ? problem : null;
}

export type ConnectAttempt = {
  startedAt: number;
  previousCheckedAt: string | null;
};

const CLOCK_SKEW_MS = 60_000;

export type ConnectPollOutcome =
  | { kind: "connected" }
  | { kind: "failed"; problem: ConnectionSignInProblem }
  | { kind: "waiting" };

export function connectPollOutcome(
  match: (ProblemConnection & Pick<DenExternalMcpConnection, "connectedForMe" | "connectedAt">) | undefined,
  attempt: ConnectAttempt,
  options: { previousConnectedAt: string | null; reconnectPending: boolean },
): ConnectPollOutcome {
  if (!match) return { kind: "waiting" };
  if (match.connectedForMe && !options.reconnectPending && typeof match.connectedAt === "string"
    && match.connectedAt.length > 0 && (!options.previousConnectedAt || match.connectedAt > options.previousConnectedAt)) {
    return { kind: "connected" };
  }
  const readiness = match.readiness;
  if (!readiness || readiness.status !== "could_not_verify" || readiness.checkedAt === attempt.previousCheckedAt) return { kind: "waiting" };
  const checkedAt = Date.parse(readiness.checkedAt);
  if (!Number.isFinite(checkedAt) || checkedAt < attempt.startedAt - CLOCK_SKEW_MS) return { kind: "waiting" };
  const problem = problemFrom(match);
  return problem ? { kind: "failed", problem } : { kind: "waiting" };
}
