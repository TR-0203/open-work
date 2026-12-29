import { getToolName } from "ai"
import { getToolFamily, type AnyToolPart } from "@/lib/tool-aggregate"
import { isToolPartInFlight } from "@/lib/tool-activity"
import { fileActivityLabel } from "./file-activity-label"
import { commandIntent } from "./command-intent"
import { browserActivityLabel, isBrowserStep } from "./browser-activity-label"

const subjects = [
  [/\bproducts?\b/, "产品页面"], [/\b(nav|navigation|menu|navbar)\b/, "导航"],
  [/\b(home|homepage)\b/, "首页"], [/\b(settings|preferences)\b/, "设置"],
  [/\b(notify|notifications?)\b/, "通知"], [/\b(pricing|billing)\b/, "计费"],
  [/\b(calendar|schedule)\b/, "日历"], [/\b(readme|docs)\b/, "文档"],
  [/\b(artifact|artifacts)\b/, "成品"], [/\b(chat|message-list)\b/, "对话"],
] as const

function inspectionSubject(input: unknown) {
  if (!input || typeof input !== "object" || !("command" in input) || typeof input.command !== "string") return
  const command = input.command.trim()
  if (!/^(?:cat|head|tail|less|sed\s+-n)\s/.test(command)) return
  const path = command.replace(/^sed\s+-n\s+(?:'[^']*'|"[^"]*"|\S+)\s+/, "").split(/[|;&\n]/, 1)[0]?.trim().split(/\s+/).at(-1)?.replace(/^['"]|['"]$/g, "")
  if (!path || !/^[\w./-]+$/.test(path)) return
  const target = path.split("/").at(-1)?.toLowerCase().replaceAll("_", "-") ?? ""
  return subjects.find(([pattern]) => pattern.test(target))?.[1]
}

export function commandGroup(input: unknown) {
  const intent = commandIntent(input, false)
  if (intent === "已读取文件") return "file inspections"
  if (intent === "已搜索代码") return "code searches"
  return null
}

type Describe = (part: AnyToolPart) => string
type Clause = { label: string; priority: number; count: number }

export function currentActionLabel(parts: readonly AnyToolPart[], describe: Describe): string | undefined {
  const part = parts.findLast(isToolPartInFlight)
  if (!part) return
  const label = rankedClauses([part], describe, "live")[0]?.label.trim().replace(/\.+$/, "")
  if (!label || label === getToolName(part) || label === part.toolCallId || /[{}]|^\[/.test(label)) return "正在处理"
  return label
}

export function turnRecap(parts: readonly AnyToolPart[], describe: Describe): string | undefined {
  const calls = new Map<string, AnyToolPart>()
  for (const part of parts) {
    calls.set(part.toolCallId, part.state === "input-streaming" || part.state === "input-available"
      ? { ...part, state: "output-available", output: undefined } : part)
  }
  return together(rankedClauses([...calls.values()], describe, "recap"), calls.size)
}

export function foldedActivity(parts: readonly AnyToolPart[], describe: Describe) {
  return together(rankedClauses(parts, describe, "folded"))
}

function together(clauses: Clause[], total?: number) {
  const first = clauses[0]
  if (!first) return
  const next = clauses.find(({ label }) => label !== first.label && !/^(?:正在运行|已运行) \d* ?个?命令$|^私密数值操作$|^已使用私密数值$/.test(label))
  const second = next && first.label.length + next.label.length <= 86 ? next : undefined
  const label = second ? `${first.label}，${second.label}` : first.label
  const more = total === undefined ? 0 : total - first.count - (second?.count ?? 0)
  const last = second && clauses.find(clause => clause.label !== first.label && clause.label !== second.label)
  if (last && last.count === more && label.length + last.label.length <= 86) return `${label}，${last.label}`
  return more ? `${label}，另有 ${more} 个步骤` : label
}

function rankedClauses(parts: readonly AnyToolPart[], describe: Describe, mode: "live" | "recap" | "folded") {
  const buckets = new Map<string, AnyToolPart[]>()
  for (const part of parts) {
    const name = getToolName(part)
    const tool = name === "search" && mode !== "folded" ? "capability-search" : name
    const kind = getToolFamily(part) ?? (isBrowserStep(part) ? "browser" : tool)
    const group = buckets.get(kind) ?? []
    group.push(part)
    buckets.set(kind, group)
  }
  const candidates: Clause[] = []
  for (const [kind, group] of buckets) {
    const active = group.findLast(isToolPartInFlight)
    const last = active ?? group.at(-1)
    if (!last) continue
    const n = group.length
    const add = (label: string | null | undefined, priority: number, running = Boolean(active), count = n) => {
      if (label) candidates.push({ label, priority: priority + (running ? 100 : 0), count })
    }
    switch (kind) {
      case "edit": case "read": case "search":
        add(fileActivityLabel(group, Boolean(active)), kind === "edit" ? 90 : kind === "read" ? 35 : 30)
        break
      case "browser": add(browserActivityLabel(group, Boolean(active)), 75); break
      case "task": add(active ? "正在与智能体协作" : n === 1 ? "已调用智能体" : `已调用智能体 ${n} 次`, 70); break
      case "webfetch": add(`${active ? "正在读取" : "已读取"} ${n} 个网页`, 70); break
      case "websearch": add(`${active ? "正在搜索" : "已搜索"}网页${n > 1 ? `（${n} 次搜索）` : ""}`, 72); break
      case "command": case "shell": {
        if (mode === "live") {
          add(commandIntent(last.input, true) ?? "正在运行命令", 1)
          break
        }
        const targets = new Set<string>()
        const intents = new Map<string, { part: AnyToolPart; count: number }>()
        for (const part of group) {
          const intent = commandIntent(part.input, false)
          if (!intent) continue
          if (intent === "已读取文件") {
            const subject = inspectionSubject(part.input)
            if (subject) targets.add(subject)
          }
          const entry = intents.get(intent) ?? { part, count: 0 }
          entry.count++
          if (isToolPartInFlight(part)) entry.part = part
          intents.set(intent, entry)
        }
        for (const [intent, { part, count }] of intents) {
          if (intent === "已读取文件" && targets.size) {
            const reading = active && commandIntent(active.input, false) === intent
            add(`${reading ? "正在查看" : "已查看"}${[...targets].slice(0, 2).join("和")}`, 64, Boolean(reading), count)
            continue
          }
          const running = isToolPartInFlight(part)
          const label = commandIntent(part.input, running)
          const priority = /测试|检查|类型|代码风格|构建/.test(intent) ? 80 : intent === "已搜索代码" ? 44 : 25
          add(count > 1 && intent === "已搜索代码" ? `${running ? "正在执行" : "已执行"} ${count} 次代码搜索` : label, priority, running, count)
        }
        if (!intents.size) add(`${active ? "正在运行" : "已运行"} ${n} 个命令`, 1, false)
        break
      }
      case "use_private_values": add(mode === "live" ? "正在使用私密数值" : mode === "recap" ? "已使用私密数值" : "私密数值操作", 3); break
      case "skill": add(n === 1 ? describe(last) : `已使用 ${n} 项技能`, 10); break
      default: add(describe(last), 68, Boolean(active), 1)
    }
  }
  return candidates.sort((a, b) => b.priority - a.priority)
}

export function thoughtHeading(text: string): string | undefined {
  const heading = [...text.matchAll(/^\s*\*\*(.+?)\*\*\s*$/gm)].at(-1)?.[1]
  const sentence = text.split(/\n\s*\n/).findLast(paragraph => paragraph.trim())?.trim().split(/(?<=[.!?])\s/, 1)[0]
  const label = (heading ?? sentence)?.replace(/[*_#>]/g, "").replace(/\s+/g, " ").trim().replace(/[.:]$/, "")
  if (!label || label.length < 8 || label.length > 90 || /[`{}<>\\]|https?:|\/[\w.-]+\//.test(label)) return
  return label.charAt(0).toUpperCase() + label.slice(1)
}
