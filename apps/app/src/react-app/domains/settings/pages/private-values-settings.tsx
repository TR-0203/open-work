import { useId } from "react";
import { Lock } from "lucide-react";
import { PRIVATE_VALUE_MEMBER_DIALS, type PrivateValueMemberDial } from "@openwork/types/den/private-value-layers";
import type { DesktopCommandArgs, PrivateValueSettings } from "@openwork/types/desktop-ipc";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LayoutSectionItemDescription, LayoutSectionItemTitle } from "../settings-layout";

const ASK_TITLE = "使用私密值前先询问";
const ASK_DIAL_LABELS: Record<PrivateValueMemberDial, string> = {
  every_time: "每次询问",
  per_chat: "每次对话询问一次",
  remember: "询问一次并记住",
};
const ASK_MEANING: Record<PrivateValueMemberDial, string> = {
  every_time: "每次使用前都会询问你。",
  per_chat: "在一次对话中首次同意后，该对话中的程序或该网站均可使用该密钥；访问新网站时仍会询问。",
  remember: "首次同意后将为此工作区或该网站记住选择，直到你移除为止；访问新网站时仍会询问。",
};

export function PrivateValueAsk({ ask, busy, onChoose }: {
  ask: PrivateValueSettings["ask"];
  busy: boolean;
  onChoose: (choice: PrivateValueMemberDial) => void;
}) {
  const id = useId();
  const available = PRIVATE_VALUE_MEMBER_DIALS.slice(0, PRIVATE_VALUE_MEMBER_DIALS.indexOf(ask.max) + 1);
  const selected = available.includes(ask.dial) ? ask.dial : ask.max;
  return (
    <div className="flex w-full flex-col gap-2" data-testid="settings-private-values-ask">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <LayoutSectionItemTitle>{ASK_TITLE}</LayoutSectionItemTitle>
        <ToggleGroup aria-label={ASK_TITLE} aria-describedby={`${id}-meaning${ask.lockedReason ? ` ${id}-lock` : ""}`} variant="segmented" size="sm" spacing={1}
          className="max-w-full flex-wrap" disabled={busy} value={[selected]} onValueChange={([value]) => {
            const next = available.find((choice) => choice === value);
            if (next && next !== selected) onChoose(next);
          }}>
          {PRIVATE_VALUE_MEMBER_DIALS.map((choice) => (
            <ToggleGroupItem key={choice} value={choice} data-value={choice} data-testid="settings-private-values-ask-option" disabled={!available.includes(choice)}
              className="text-xs disabled:opacity-100">
              {ASK_DIAL_LABELS[choice]}
              {!available.includes(choice) ? <Lock aria-hidden className="size-3" /> : null}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <p id={`${id}-meaning`} className="text-sm text-muted-foreground">{ASK_MEANING[selected]}</p>
      {ask.lockedReason ? (
        <p id={`${id}-lock`} data-testid="settings-private-values-ask-lock" className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock aria-hidden className="size-3 shrink-0" />{ask.lockedReason}
        </p>
      ) : null}
    </div>
  );
}

type Secret = PrivateValueSettings["secrets"][number];
type Use = Secret["uses"][number];
type RemoveKind = DesktopCommandArgs<"computerRemovePrivateValue">[0];
const REMOVE_KIND = { always: "grant", chat: "grant", exact: "always", kept: "kept", remembered: "remembered" } as const satisfies Record<Exclude<Use["kind"], "organization">, RemoveKind>;

const USE_ATTRIBUTION: Record<Use["kind"], string> = {
  always: "已设为始终允许", chat: "已允许在单次对话中使用，直到退出 OpenWork", exact: "已允许此精确使用",
  kept: "已在单次对话中保留，直到退出 OpenWork", remembered: "已记住此来源", organization: "已允许此操作",
};

export function PrivateValueSecretRow({ secret, changing, remove }: {
  secret: Secret;
  changing: string | null;
  remove: (kind: RemoveKind, id: string) => void;
}) {
  return (
    <li className="flex min-w-0 flex-col gap-1 py-3" data-testid="settings-private-values-secret">
      <LayoutSectionItemTitle className="flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <bdi className="break-all font-mono">{secret.name}</bdi>
        <span className="break-words text-xs font-normal text-muted-foreground">来源：{secret.source}</span>
      </LayoutSectionItemTitle>
      <ul className="flex flex-col gap-1 ps-3">
        {secret.uses.map((use) => {
          const forget = use.kind === "kept" || use.kind === "remembered";
          const action = forget ? "忘记" : "停止允许";
          const kind = use.kind !== "organization" && use.removable ? REMOVE_KIND[use.kind] : null;
          return (
            <li key={`${use.kind}:${use.sessionId ?? ""}:${use.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="settings-private-values-secret-use" data-kind={use.kind}>
              <div className="flex min-w-0 flex-1 basis-48 flex-col">
                <span className="break-words">{use.place}</span>
                {use.blocked ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Lock aria-hidden className="size-3 shrink-0" />未生效：已被你的组织阻止</span> : null}
              </div>
              <span className="min-w-0 break-words text-xs text-muted-foreground">{use.by} {USE_ATTRIBUTION[use.kind]}</span>
              {kind ? (
                <Button size="xs" variant="outline" disabled={changing !== null} aria-busy={changing === use.id} aria-label={`${action} ${secret.name}（${use.place}）`}
                  data-testid="settings-private-values-secret-remove" onClick={() => remove(kind, use.id)}>{action}</Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {secret.askAnyway ? (
        <div className="flex flex-wrap items-center justify-between gap-2 ps-3">
          <LayoutSectionItemDescription className="text-xs">你已选择每次询问</LayoutSectionItemDescription>
          <Button size="xs" variant="outline" disabled={changing !== null} aria-busy={changing === secret.id} aria-label={`停止对 ${secret.name} 每次询问`}
            data-testid="settings-private-values-secret-remove" onClick={() => remove("ask_anyway", secret.id)}>停止每次询问</Button>
        </div>
      ) : null}
    </li>
  );
}

type Activity = PrivateValueSettings["activity"][number];
const RESULT: Record<Activity["result"], string> = { used: "已使用", declined: "你已拒绝", blocked: "已阻止", off: "此处已关闭", failed: "未完成" };

export function PrivateValueActivityRow({ entry }: { entry: Activity }) {
  const at = new Date(entry.at);
  return (
    <li data-testid="settings-private-values-activity-row" data-result={entry.result} className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
      <time dateTime={at.toISOString()} title={at.toLocaleString()} className="w-16 shrink-0 text-xs tabular-nums text-muted-foreground">{at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>
      <div className="flex min-w-0 flex-1 basis-40 flex-col">
        <bdi className="break-all font-mono font-medium">{entry.secret}</bdi>
        <span className="break-words text-xs text-muted-foreground">{entry.place}</span>
      </div>
      <div className="ml-auto min-w-0 text-end">
        <div className="inline-flex items-center gap-1">{entry.result === "blocked" ? <Lock aria-hidden className="size-3" /> : null}{RESULT[entry.result]}{entry.automatic ? "（未询问）" : ""}</div>
        {entry.result !== "declined" || entry.by !== "You" ? (
          <div className="break-words text-xs text-muted-foreground">{entry.result === "used" ? `${entry.by} 允许了此操作` : `决策方：${entry.by}`}</div>
        ) : null}
      </div>
    </li>
  );
}
