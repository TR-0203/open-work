import type { AutomationSharing, SharedAutomation, UpdateAutomationSharing } from "@openwork/types/automations"
import type { DenLibraryOrgDirectory } from "@/app/lib/den-library"
import { formatAutomationSchedule } from "./automation-format"

export type AutomationAudienceDraft = {
  orgWide: boolean
  people: Array<{ id: string; name: string }>
  teams: Array<{ id: string; name: string }>
}

export function automationAudienceDraft(sharing: AutomationSharing, directory: DenLibraryOrgDirectory): AutomationAudienceDraft {
  return {
    orgWide: sharing.orgWide,
    people: [...new Set(sharing.memberIds)].filter((id) => id !== directory.currentMemberId).map((id) => ({
      id, name: directory.members.find((member) => member.id === id)?.name ?? "不可用的成员",
    })),
    teams: [...new Set(sharing.teamIds)].map((id) => ({
      id, name: directory.teams.find((team) => team.id === id)?.name ?? "不可用的团队",
    })),
  }
}

export function automationSharingInput(draft: AutomationAudienceDraft): UpdateAutomationSharing {
  return {
    orgWide: draft.orgWide,
    memberIds: [...new Set(draft.people.map((person) => person.id))].sort(),
    teamIds: [...new Set(draft.teams.map((team) => team.id))].sort(),
  }
}

export function automationShareLabel(sharing: AutomationSharing | undefined) {
  return sharing && (sharing.orgWide || sharing.memberIds.length > 0 || sharing.teamIds.length > 0) ? "已共享" : "共享"
}

export function automationSharingSuccess(sharing: AutomationSharing, directory: DenLibraryOrgDirectory) {
  if (sharing.orgWide) return "已共享给组织内所有人"
  if (!sharing.memberIds.length && !sharing.teamIds.length) return "已取消共享"
  const people = new Set(sharing.memberIds)
  for (const team of directory.teams) {
    if (sharing.teamIds.includes(team.id)) for (const id of team.memberIds) people.add(id)
  }
  if (directory.currentMemberId) people.delete(directory.currentMemberId)
  return `已共享给 ${people.size} 位成员`
}

export function filterSharedAutomations(items: SharedAutomation[], query: string) {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return items
  return items.filter((item) => [
    item.name,
    item.sharedBy.name,
    formatAutomationSchedule(item.schedule),
    item.executionTarget === "cloud" ? "云端电脑" : "桌面电脑",
    item.action.kind === "agent" ? item.action.instructions : "",
  ].some((value) => value.toLowerCase().includes(normalized)))
}

export function describeAutomationSharingError(error: unknown, action: "share" | "copy" = "share") {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : null
  const status = typeof error === "object" && error !== null && "status" in error ? error.status : null
  if (code === "automation_share_org_wide_forbidden") return "你没有向组织内所有人共享的权限，请联系组织所有者或管理员修改共享权限。"
  if (code === "automation_share_target_invalid") return "所选成员或团队已不可用，请移除后重试保存。"
  if (code === "automation_not_found") return "此自动化任务已不再共享给你，请刷新列表查看可用项。"
  if (code === "feature_disabled") return "自动化任务共享已不可用，请返回自动化任务列表继续。"
  if (code === "automation_desktop_disabled") return "桌面端自动化任务已禁用，请联系组织所有者或管理员启用。"
  if (code === "automation_cloud_disabled") return "云端自动化任务已禁用，请联系组织所有者或管理员启用。"
  if (status === 409 && (code === "model_access_lost" || code === "provider_unavailable")) {
    const message = error instanceof Error ? error.message.trim() : "该模型对你不可用。"
    return `${message} 请联系组织所有者或管理员申请模型访问权限，然后重试添加此自动化任务。`
  }
  return action === "copy"
    ? "无法添加此自动化任务，请检查网络连接后重试。"
    : "无法更新共享设置，请检查网络连接后重试。"
}
