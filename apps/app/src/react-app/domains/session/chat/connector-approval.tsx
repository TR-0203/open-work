import { ChevronRight } from "lucide-react"
import { Fragment } from "react"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { revealHidden, visiblePrivateValueText } from "../computer/private-value-why"

export type ApprovalDescription = {
  title: string
  incomplete: boolean
  details: { label: string; value: string }[]
  external?: boolean
}

export function approvalPreview(value: string) {
  const clean = visiblePrivateValueText(value)
  return clean.length > 72 ? `${clean.slice(0, 72)}…` : clean
}

export function approvalObject(value: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(value)
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) return Object.fromEntries(Object.entries(parsed))
  } catch {
    return undefined
  }
}

export function connectorApprovalDescription(detail: string, command?: string, resources?: readonly string[]): ApprovalDescription {
  const mismatched = (resource: string) => resources !== undefined && (resources.length !== 1 || resources[0] !== resource)
  const clipped = detail.length >= 2000 || Boolean(command)
  const [heading = "", ...rest] = detail.split("\n")
  const inputs = rest.join("\n")
  const searchPrefix = "Search connected accounts: "
  const searchWritesPrefix = "Search connected accounts including actions that make changes: "
  const search = heading.startsWith(searchPrefix) || heading.startsWith(searchWritesPrefix)
  if (search) {
    const includeWrites = heading.startsWith(searchWritesPrefix)
    const rawQuery = detail.slice((includeWrites ? searchWritesPrefix : searchPrefix).length)
    let query = ""
    try {
      const decoded: unknown = JSON.parse(rawQuery)
      if (typeof decoded === "string") query = decoded
    } catch {
      query = ""
    }
    const scope = includeWrites ? "查找读写操作" : "搜索可用的连接器操作"
    return {
      title: query ? `${scope}：“${approvalPreview(query)}”？` : `${scope}？`,
      incomplete: clipped || !query.trim() || mismatched(query),
      details: [{ label: "搜索查询", value: rawQuery }],
    }
  }

  const legacyPrefix = "Read connected account: "
  const readPrefix = "Read from a connected account: "
  const writePrefix = "Run a connector action that may change your connected account: "
  const legacy = heading.startsWith(legacyPrefix)
  const read = legacy || heading.startsWith(readPrefix)
  const external = heading.startsWith(writePrefix)
  const prefix = legacy ? legacyPrefix : external ? writePrefix : readPrefix
  const target = read || external ? heading.slice(prefix.length) : ""
  const capability = /^(?:mcp|native):([\w-]{1,128}):([\w.-]{1,128})$/.exec(target)
  const operation = (legacy ? target : capability?.[2] ?? "").replace(/[_.-]+/g, " ").trim()
  const argumentsPrefix = "Arguments: "
  const args = legacy ? inputs : inputs.startsWith(argumentsPrefix) ? inputs.slice(argumentsPrefix.length) : ""
  return {
    title: operation && read ? `从已连接账号读取：${approvalPreview(operation)}？智能体将收到结果。`
      : operation && external ? `在已连接账号中运行“${approvalPreview(operation)}”？这可能会修改数据且无法在此撤消。`
      : "无法验证连接器操作",
    external,
    incomplete: clipped || !operation || !approvalObject(args) || mismatched(target)
      || (resources !== undefined && !capability) || (external && !target.startsWith("mcp:")),
    details: [
      ...(target || heading ? [{ label: capability ? "连接器操作引用" : "请求的操作", value: target || heading }] : []),
      ...(inputs ? [{ label: "请求输入", value: args || inputs }] : []),
      ...(command ? [{ label: "命令", value: command }] : []),
    ],
  }
}

export function ApprovalRequestDetails({ details }: { details: ApprovalDescription["details"] }) {
  if (!details.length) return null
  return (
    <Collapsible>
      <CollapsibleTrigger type="button" className="group inline-flex min-h-11 items-center gap-1 rounded-sm text-start hover:text-dls-text focus-visible:ring-2 focus-visible:ring-ring pointer-fine:min-h-7">
        <ChevronRight className="size-3.5 shrink-0 group-data-panel-open:rotate-90" aria-hidden="true" />请求详情
      </CollapsibleTrigger>
      <CollapsibleContent>
        <dl tabIndex={0} aria-label="请求详情" className="my-1 max-h-[30dvh] space-y-2 overflow-y-auto border-l border-dls-border pl-3 pr-1 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          {details.map(({ label, value }) => (
            <div key={label}>
              <dt className="font-medium text-dls-text">{label}</dt>
              <dd>{value === "" ? <span>空文本</span> : (
                <code dir="ltr" className="block whitespace-pre-wrap wrap-anywhere">
                  {value.split("\n").map((line, index) => <Fragment key={index}>{index > 0 ? "\n" : null}{revealHidden(line).parts}</Fragment>)}
                </code>
              )}</dd>
            </div>
          ))}
        </dl>
      </CollapsibleContent>
    </Collapsible>
  )
}
