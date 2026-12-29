import type { DeviceShareOptions } from "@openwork/types/den/device-provider-share";
import { isCloudManagedProviderKey } from "../../connections/provider-auth/cloud-provider-config";
import type { ProviderCredentialHealth } from "../../connections/provider-auth/credential-health";
import type { SharedDeviceProviderArrival } from "../../connections/provider-auth/shared-provider-sync";

export type ShareableDeviceProvider = { id: string; name: string; source?: "env" | "api" | "config" | "custom" };

export function deviceShareCandidates(
  providers: readonly ShareableDeviceProvider[],
  health: (providerId: string) => ProviderCredentialHealth,
): ShareableDeviceProvider[] {
  return providers.filter((provider) => provider.source === "api" && !isCloudManagedProviderKey(provider.id) && health(provider.id) !== "rejected");
}

export type DeviceProviderShareRow =
  | { state: "shareable" }
  | { state: "shared"; sharedAs: string };

export function deviceProviderShareRows(
  options: DeviceShareOptions | null | undefined,
  candidates: readonly ShareableDeviceProvider[],
): ReadonlyMap<string, DeviceProviderShareRow> {
  const rows = new Map<string, DeviceProviderShareRow>();
  if (!options?.canShare) return rows;
  for (const provider of options.providers) {
    if (!candidates.some((candidate) => candidate.id === provider.providerId)) continue;
    if (provider.status === "shareable") rows.set(provider.providerId, { state: "shareable" });
    else if (provider.status === "shared") rows.set(provider.providerId, { state: "shared", sharedAs: provider.sharedAs?.trim() || provider.name });
  }
  return rows;
}

export type OrganizationShareEmptyState =
  | { kind: "share"; provider: { id: string; name: string } }
  | { kind: "add" }
  | { kind: "locked"; managerName: string | null }
  | null;

export function organizationShareEmptyState(
  options: DeviceShareOptions | null | undefined,
  candidates: readonly ShareableDeviceProvider[],
): OrganizationShareEmptyState {
  if (!options) return null;
  if (!options.canShare) return options.blocker === "no_permission" ? { kind: "locked", managerName: options.managerName?.trim() || null } : null;
  const rows = deviceProviderShareRows(options, candidates);
  const first = candidates.find((candidate) => rows.get(candidate.id)?.state === "shareable");
  return first ? { kind: "share", provider: { id: first.id, name: first.name } } : { kind: "add" };
}

export function shareLockedLine(managerName: string | null, organizationName: string): string {
  return `${managerName || "你的工作区所有者"} 负责管理 ${organizationName} 的 AI 提供商。`;
}

export function shareConsentFacts(input: { providerName: string; organizationName: string; guided?: boolean }): Array<{ label: string; value: string }> {
  return [
    { label: "可用成员", value: `${input.organizationName} 中的所有人，包括你之后邀请的成员` },
    { label: "你的密钥", value: input.guided
      ? "副本将加密存储在 AI Gateway 中，成员永远无法看到。之后你可以选择是否也保留在此设备上"
      : "将离开此设备并加密存储在 AI Gateway 中，成员永远无法看到" },
    { label: "费用", value: `成员的使用费用将计入你的 ${input.providerName} 账号` },
    { label: "更改权限", value: "可在 AI Gateway 中限制使用范围或移除" },
  ];
}

export function shareFailureMessage(error: unknown): string {
  const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : "";
  switch (code) {
    case "already_shared": return "你的组织已拥有此提供商。";
    case "not_shareable": return "此提供商无法从此设备共享。请改为在 AI Gateway 中添加。";
    case "no_device_key": return "此设备上未保存该提供商的 API 密钥。";
    case "forbidden": return "只有管理 AI Gateway 的人员可以共享提供商。";
    case "gateway_unavailable": return "此 OpenWork 尚未配置 AI Gateway。";
    case "feature_disabled": return "你的组织未启用从设备共享提供商的功能。";
    case "share_unconfirmed": return "OpenWork Cloud 未确认此次共享。请先检查「AI 提供商」再重试。";
    case "account_mismatch": return "请使用当前已登录此设备的账号进行验证。";
    case "no_session":
    case "organization_mismatch": return "你的账号或组织已变更。请关闭此窗口并重试。";
    case "share_failed":
    case "den_unreachable": return "无法共享此提供商，未共享任何内容。";
    default: return "无法确认此次共享。请先检查「AI 提供商」再重试。";
  }
}

export function shareNeedsVerification(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "verification_required";
}

export function shareNeedsReview(error: unknown): boolean {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
  return typeof code !== "string" || ![
    "already_shared", "not_shareable", "no_device_key", "forbidden", "gateway_unavailable",
    "feature_disabled", "no_session", "organization_mismatch", "account_mismatch",
    "share_failed", "den_unreachable", "verification_required", "invalid_provider",
  ].includes(code);
}

export type SharedProviderArrival = SharedDeviceProviderArrival;

export function shareOutcomeFacts(input: { providerName: string; organizationName: string; arrival: SharedProviderArrival }): Array<{ label: string; value: string }> {
  if (input.arrival.status === "pending") return [
    { label: "已共享", value: `${input.organizationName} 已在 AI Gateway 中拥有 ${input.providerName}` },
    { label: "此设备", value: `暂未在此处的「来自 ${input.organizationName}」下列出。你在此设备上的密钥仍可正常使用` },
  ];
  return [
    { label: "共享名称", value: `${input.arrival.name}，列在「来自 ${input.organizationName}」下` },
    { label: "使用组织副本", value: `将从此设备移除你的密钥。${input.providerName} 模型将通过 ${input.organizationName} 运行` },
    { label: "两者都保留", value: `你的密钥保留在此设备上，${input.providerName} 模型将同时显示两个来源` },
  ];
}

export function shareOutcomeTitle(input: { providerName: string; organizationName: string; arrival: SharedProviderArrival }): string {
  return input.arrival.status === "arrived"
    ? `${input.providerName} 已与 ${input.organizationName} 共享`
    : `${input.providerName} 已共享，但尚未同步到此设备`;
}
