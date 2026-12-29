/** @jsxImportSource react */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { RemoteSessionAccessMode } from "@openwork/types/automations";
import type { RemoteSessionAccessState } from "@/app/lib/desktop";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ConfirmModal } from "@/react-app/design-system/modals/confirm-modal";
import { LayoutSection, LayoutSectionHeader, LayoutSectionTitle } from "../settings/settings-layout";

export const sessionAccessQueryKey = ["desktop", "remote-session-access"] as const;
const SESSION_ACCESS_REFRESH_MS = 5_000;
const HEADING = "其他设备可在此电脑上执行的操作";
const NOT_CONNECTED = "此电脑连接到你的组织后可用。";

const CHOICES: ReadonlyArray<{ mode: RemoteSessionAccessMode; title: string; description: string }> = [
  { mode: "off", title: "不允许任何操作", description: "你的其他设备、Workbot 和 Agent 无法在此电脑上发起或访问任何内容。" },
  { mode: "created", title: "在此发起任务", description: "为你工作的其他设备、Workbot 和 Agent 可在此电脑上发起任务，并跟踪、继续和回复由它们发起的任务。" },
  { mode: "all", title: "同时打开我在此处发起的会话", description: "它们还可以打开你在此电脑上发起的会话，继续、停止这些会话，并回答其中的问题和权限请求。" },
];

export function lockedReason(mode: RemoteSessionAccessMode, state: RemoteSessionAccessState): string | null {
  if (!state.connected) return NOT_CONNECTED;
  if (mode === "off") return null;
  if (state.ceiling === "off") return "你的组织已关闭此功能。";
  if (mode === "created") return null;
  if (!state.supported) return "请重新登录或更新 OpenWork 以使用此功能。";
  if (state.ceiling === null) return NOT_CONNECTED;
  if (state.ceiling === "created") return "你的组织仅允许远程发起的任务。";
  return null;
}

function unchosenNote(state: RemoteSessionAccessState): string | null {
  if (!state.connected || state.mode !== null) return null;
  if (state.optIn) return "你尚未允许此电脑，因此不会接收任何远程请求。";
  return state.effective === "created" ? "你尚未做出选择。和之前一样，目前允许从你的其他设备发起的任务。" : null;
}

function describeChoices(state: RemoteSessionAccessState) {
  let written: string | null = null;
  return CHOICES.map(choice => {
    const reason = lockedReason(choice.mode, state);
    const stored = state.mode === choice.mode;
    const note = reason === null ? null : stored ? `未生效。${reason}` : reason === written ? null : reason;
    if (note !== null) written = reason;
    return { ...choice, locked: reason !== null, note };
  });
}

export function SessionAccessSection() {
  const bridge = typeof window === "undefined" ? undefined : window.__OPENWORK_ELECTRON__?.remoteSessionAccess;
  if (!bridge?.get || !bridge.set) return null;
  return <SessionAccessChoices read={bridge.get} write={bridge.set} />;
}

function SessionAccessChoices({ read, write }: {
  read: () => Promise<RemoteSessionAccessState>;
  write: (mode: RemoteSessionAccessMode) => Promise<RemoteSessionAccessState>;
}) {
  const query = useQuery({ queryKey: sessionAccessQueryKey, queryFn: () => read(), refetchInterval: SESSION_ACCESS_REFRESH_MS, retry: false });
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const state = query.data;
  const shown = state?.connected ? state.mode ?? state.effective : null;
  const note = state ? unchosenNote(state) : null;
  async function choose(mode: RemoteSessionAccessMode) {
    setConfirming(false);
    setFailed(false);
    setSaving(true);
    try {
      await write(mode);
    } catch {
      setFailed(true);
    }
    await query.refetch();
    setSaving(false);
  }
  return <LayoutSection>
    <LayoutSectionHeader><LayoutSectionTitle>{HEADING}</LayoutSectionTitle></LayoutSectionHeader>
    {query.isPending ? <div aria-label="正在检查此电脑的选择" className="h-12 animate-pulse rounded bg-muted motion-reduce:animate-none" /> : null}
    {query.isError && !state ? <div role="alert" className="flex flex-wrap items-center gap-3 text-sm"><span>无法读取此电脑的选择。</span><Button size="sm" variant="outline" onClick={() => void query.refetch()}>重试</Button></div> : null}
    {state ? <RadioGroup aria-label={HEADING} value={shown ?? ""} onValueChange={next => { if (next === "all") setConfirming(true); else if (next === "off" || next === "created") void choose(next); }}>
      {describeChoices(state).map(choice => <FieldLabel key={choice.mode} htmlFor={`session-access-${choice.mode}`}><Field orientation="horizontal">
        <RadioGroupItem
          id={`session-access-${choice.mode}`}
          value={choice.mode}
          disabled={saving || choice.locked}
          onClick={() => { if (state.mode === null && shown === choice.mode) void choose(choice.mode); }}
        />
        <FieldContent>
          <FieldTitle>{choice.title}</FieldTitle>
          <FieldDescription>{choice.description}</FieldDescription>
          {choice.note ? <FieldDescription data-testid={`session-access-reason-${choice.mode}`}>{choice.note}</FieldDescription> : null}
        </FieldContent>
      </Field></FieldLabel>)}
    </RadioGroup> : null}
    {note ? <p role="status" data-testid="session-access-unchosen" className="text-sm text-muted-foreground">{note}</p> : null}
    {failed ? <p role="alert" className="text-sm text-destructive">无法更改此设置，请重试。</p> : null}
    <ConfirmModal
      open={confirming}
      title="允许其他设备访问所有会话？"
      message="为你工作的其他设备、Workbot 和 Agent 将能够打开此电脑上的任何会话，继续、停止这些会话，并回答其中的问题和权限请求。你可以随时在此关闭。"
      confirmLabel="允许所有会话"
      cancelLabel="取消"
      onConfirm={() => void choose("all")}
      onCancel={() => setConfirming(false)}
    />
  </LayoutSection>;
}
