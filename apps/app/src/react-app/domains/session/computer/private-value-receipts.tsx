import type { PrivateValueReceipt } from "@openwork/types/desktop-ipc"
import { desktopBridge } from "@/app/lib/desktop"
import { Button } from "@/components/ui/button"
import { usePrivateValueAction } from "./private-value-chat"
import { revealHidden } from "./private-value-why"

const actionLabels = { stop: "停止允许", ask_next_time: "下次询问我", request_access: "请求权限", undo: "撤销" }
const results = { stopped: "已停止，下次将询问你。", asking: "下次将询问你。", requested: "已请求权限。" }
const verbs = { run: "运行", send: "向以下目标发送请求：", fill: "在以下位置填充字段：" }
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })

function ReceiptRow({ sessionId, receipt }: { sessionId: string; receipt: PrivateValueReceipt }) {
  const update = usePrivateValueAction(sessionId, (action: keyof typeof actionLabels) => desktopBridge.computerPrivateValueReceiptAction(sessionId, receipt.id, action))
  const action = receipt.done ? receipt.done === "requested" ? "undo" : null : receipt.offer
  const used = receipt.state === "used" || receipt.state === "approved"
  const names = receipt.secrets.length > 2 ? `${receipt.secrets.length} 个私密值` : revealHidden(receipt.secrets.join(" 和 ")).parts
  return <li data-testid="session-private-value-receipt" data-state={receipt.state} className="flex min-w-0 flex-wrap items-baseline gap-x-3 text-sm leading-5 text-muted-foreground">
    <span className="wrap-anywhere">{used ? <>已使用 {names} {verbs[receipt.action]} {revealHidden(receipt.place).parts}</> : <>未使用 {names}</>}{receipt.failed && "（未完成）"}</span>
    <time className="whitespace-nowrap tabular-nums" dateTime={new Date(receipt.at).toISOString()}>{clock.format(receipt.at)}</time>
    <div className="flex min-w-0 basis-full flex-wrap items-center gap-x-2 wrap-anywhere">
      <span>{revealHidden(receipt.decided).parts}</span>
      {receipt.done && <span role="status">{results[receipt.done]}</span>}
      {action && <Button size="xs" type="button" variant="ghost" data-testid="session-private-value-receipt-action" disabled={update.isPending} className="h-5 px-1 text-sm font-normal underline decoration-foreground/20 underline-offset-4" onClick={() => update.mutate(action)}>{actionLabels[action]}</Button>}
      {update.isError && <p role="alert" className="basis-full text-red-11">未能保存。</p>}
    </div>
  </li>
}

export function PrivateValueReceiptList({ sessionId, receipts }: { sessionId: string; receipts: readonly PrivateValueReceipt[] }) {
  const groups: PrivateValueReceipt[][] = []
  for (const receipt of receipts) {
    const group = groups.at(-1)
    const prev = group?.at(-1)
    if (group && prev && !prev.done && !receipt.done && (receipt.state === "used" || receipt.state === "approved") &&
      prev.state === receipt.state && prev.action === receipt.action && prev.place === receipt.place &&
      prev.failed === receipt.failed && prev.approval === receipt.approval && prev.decided === receipt.decided && prev.offer === receipt.offer &&
      prev.automatic === receipt.automatic && prev.by.layer === receipt.by.layer && prev.by.name === receipt.by.name &&
      prev.secrets.length === receipt.secrets.length && prev.secrets.every((key, i) => key === receipt.secrets[i])) {
      group.push(receipt)
    } else groups.push([receipt])
  }
  const row = (receipt: PrivateValueReceipt) => <ReceiptRow key={receipt.id} sessionId={sessionId} receipt={receipt} />
  return <ul data-testid="session-private-value-receipts" aria-label="私密值活动记录" className="w-full min-w-0 space-y-3 [&_li]:text-xs [&_button]:text-xs">
    {groups.map((group) => {
      const [latest, ...earlier] = group.toSorted((a, b) => b.at - a.at)
      if (!latest) return null
      if (!earlier.length) return row(latest)
      return <li key={group[0]?.id}>
        <ul>{row(latest)}</ul>
        <details className="mt-1 text-sm text-muted-foreground">
          <summary className="w-fit cursor-pointer list-none underline decoration-foreground/20 underline-offset-4 hover:text-foreground [&::-webkit-details-marker]:hidden">展开更早的 {earlier.length} 次使用记录</summary>
          <ul>{earlier.map(row)}</ul>
        </details>
      </li>
    })}
  </ul>
}
