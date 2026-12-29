import { useId } from "react"
import { KeyRound, Lock } from "lucide-react"
import { desktopBridge } from "@/app/lib/desktop"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import { usePrivateValueAction, usePrivateValueChat } from "./private-value-chat"
import { PrivateValueReceiptList } from "./private-value-receipts"
import { revealHidden } from "./private-value-why"

export function PrivateValueKeysPill({ sessionId }: { sessionId: string }) {
  const { data } = usePrivateValueChat(sessionId)
  const update = usePrivateValueAction(sessionId, (change: { key: string } | { handsOff: boolean }) => "key" in change
    ? desktopBridge.computerStopPrivateValueKey(sessionId, change.key) : desktopBridge.computerSetPrivateValueHandsOff(sessionId, change.handsOff))
  const id = useId()
  if (!data?.enabled) return null
  const actionable = data.receipts.some(receipt => !receipt.done && (receipt.offer === "request_access" || receipt.offer === "ask_next_time"))
  if (!data.keys.length && !actionable && !data.handsOff.on) return null
  const on = data.handsOff.available && data.handsOff.on
  return <Popover key={sessionId}>
    <PopoverTrigger data-testid="session-private-value-pill" render={<Button type="button" variant="ghost" size="xs" className="rounded-full bg-muted text-dls-secondary" />}>
      <KeyRound aria-hidden="true" />{data.keys.length ? `${data.keys.length} 个密钥` : "密钥"}{on && " · 免打扰"}
    </PopoverTrigger>
    <PopoverContent side="top" align="start" sideOffset={8} aria-label="本对话中的密钥" data-testid="session-private-value-keys" className="max-h-[min(70vh,var(--available-height))] w-84 max-w-[calc(100vw-2rem)] gap-0 overflow-y-auto rounded-2xl px-3 py-0">
      <h3 className="pt-3 text-sm font-medium">私密输入</h3>
      {data.keys.length > 0 && <p className="pt-2 text-xs text-dls-secondary">本对话中可用</p>}
      {data.keys.length > 0 && <ul className="divide-y divide-dls-border border-b border-dls-border">
        {data.keys.map((key) => <li key={key.id} data-testid="session-private-value-key" className="flex items-center gap-2 py-2">
          <div className="min-w-0 flex-1 text-xs leading-4.5 wrap-anywhere text-dls-secondary">
            <code className="font-medium text-dls-text">{revealHidden(key.secret).parts}</code>
            <p>{revealHidden(key.place).parts}</p>
            <p>由{revealHidden(key.by === "You" ? "你" : key.by).parts}授权，已使用 {key.uses} 次。</p>
          </div>
          {key.stoppable && <Button type="button" variant="ghost" size="xs" data-testid="session-private-value-key-stop" disabled={update.isPending} onClick={() => update.mutate({ key: key.id })}>停止</Button>}
        </li>)}
      </ul>}
      <div className="space-y-1 py-3">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={id} className="text-sm font-medium">本对话不再询问</label>
          <Switch id={id} size="sm" aria-describedby={`${id}-description`} data-testid="session-private-value-hands-off" checked={on} disabled={!data.handsOff.available || update.isPending} onCheckedChange={(handsOff) => update.mutate({ handsOff })} />
        </div>
        <div id={`${id}-description`} className="space-y-1 text-xs leading-4.5 text-dls-secondary">
          <p>程序使用这些值运行时不再询问，但访问新网站时仍会询问。</p>
          {!data.handsOff.available && data.handsOff.lockedReason && <p data-testid="session-private-value-hands-off-lock" className="flex items-start gap-1.5"><Lock className="mt-0.5 size-3 shrink-0" aria-hidden="true" />{revealHidden(data.handsOff.lockedReason).parts}</p>}
        </div>
        {update.isError && <p role="alert" className="text-xs text-red-11">未能保存。</p>}
      </div>
      {data.receipts.length > 0 && <section className="space-y-2 border-t border-dls-border py-3">
        <h4 className="text-xs font-medium">近期活动</h4>
        <PrivateValueReceiptList sessionId={sessionId} receipts={data.receipts.toSorted((a, b) => b.at - a.at)} />
      </section>}
    </PopoverContent>
  </Popover>
}
