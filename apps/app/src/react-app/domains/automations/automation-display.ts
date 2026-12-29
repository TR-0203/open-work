import type { Automation, AutomationRun, AutomationSchedule } from "@openwork/types/automations"
import { formatAutomationSchedule, formatAutomationWeekdays } from "@openwork/types/automation-schedule"
import { runResultData } from "@/react-app/kernel/automation-run-messages"
import { runStatusLabel } from "./automation-format"

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" })
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]

export function scheduleZone(zone: string) {
  return new Intl.DateTimeFormat(undefined, { timeZone: zone, timeZoneName: "longGeneric" })
    .formatToParts().find(part => part.type === "timeZoneName")?.value ?? zone
}

export function shortSchedule(schedule: AutomationSchedule, zone = localZone): string {
  if (schedule.kind === "event") return "收到事件时"
  if (schedule.kind !== "daily" && schedule.kind !== "weekly") return formatAutomationSchedule(schedule)
  const days = schedule.kind === "weekly" ? schedule.daysOfWeek : []
  const cadence = schedule.kind === "daily" || days.length === 7 ? "每天"
    : days.join() === "1,2,3,4,5" ? "工作日"
    : days.join() === "0,6" ? "周末"
    : days.length === 1 ? `每${weekdays[days[0]]}`
    : formatAutomationWeekdays(days)
  const at = clock.format(Date.UTC(2024, 0, 1, schedule.hour, schedule.minute))
  return `${cadence} ${at}${zone === schedule.timezone ? "" : ` · ${schedule.timezone.replaceAll("_", " ")}`}`
}

export function runDate(timestamp: number, zone?: string) {
  const date = new Date(timestamp)
  const includeYear = date.getFullYear() !== new Date().getFullYear()
  const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: includeYear ? "numeric" : undefined, timeZone: zone }).format(date)
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: zone }).format(date)
  return `${day} · ${time}`
}

export function nextRunLabel(task: Pick<Automation, "state" | "nextDueAt">, schedule: AutomationSchedule) {
  if (task.state === "archived") return "已归档"
  if (task.state === "inactive") return "已暂停"
  if (task.state === "needs_attention") return "需要处理"
  if (schedule.kind === "event") return "事件触发"
  if (task.nextDueAt === null) return schedule.kind === "calendar" ? "下次会议" : "未安排"
  return runDate(task.nextDueAt, schedule.timezone)
}

export function compareNextRun(a: Pick<Automation, "state" | "nextDueAt">, b: Pick<Automation, "state" | "nextDueAt">) {
  const rank = (task: typeof a) => task.state === "needs_attention" ? -1
    : task.state === "active" ? task.nextDueAt ?? Number.MAX_SAFE_INTEGER - 1 : Number.MAX_SAFE_INTEGER
  return rank(a) - rank(b)
}

export function runTitle(run: AutomationRun) {
  const status = runStatusLabel(run)
  return status.charAt(0).toUpperCase() + status.slice(1)
}

export function runPreview(run: Pick<AutomationRun, "error" | "resultSummary" | "status">) {
  if (run.error?.message.trim()) return run.error.message.trim()
  if (run.resultSummary?.trim()) return runResultData(run.resultSummary) === null ? run.resultSummary.trim() : "结构化结果"
  return run.status === "succeeded" ? "已完成（无摘要）" : ""
}
