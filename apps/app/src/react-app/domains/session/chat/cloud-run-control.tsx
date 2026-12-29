import { useQuery } from "@tanstack/react-query";
import { Cloud, Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { COMPACT_MENU_CONTENT_CLASS } from "../sidebar/compact-menu-style";
import { CloudComputerControl, type CloudDirectoryClient } from "../surface/composer/cloud-computer-control";
import { usePendingComputerStore } from "../surface/composer/pending-computer-store";
import { useRemoteHelperScope } from "../remote-threads/use-remote-helper-scope";
import { useCloudChatAccess, useDesktopFeature } from "../status/use-desktop-feature";
import { cloudEngineScope } from "@/react-app/kernel/cloud-engine";
import { cloudComputerDirectory, newChatComputer } from "./cloud-computer-preference";

export type CloudRunComputerChoice = { id: string; label: string; registered?: true };

export function CloudRunControl({ cloud, available, busy, onChange }: {
  cloud: boolean; available: boolean; busy: boolean; onChange: (cloud: boolean) => void;
}) {
  const label = cloud ? "在云端运行" : "本机设备";
  const Icon = cloud ? Cloud : Monitor;
  if (!available && !cloud) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="xs" aria-label="运行位置" aria-description={label} title={label} disabled={busy} className="text-muted-foreground @max-[560px]/composer:size-6 @max-[560px]/composer:px-0" />}>
        <Icon aria-hidden="true" /><span className="@max-[560px]/composer:sr-only">{label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" className={COMPACT_MENU_CONTENT_CLASS}>
        <DropdownMenuRadioGroup value={cloud ? "cloud" : "device"} onValueChange={value => onChange(value === "cloud")}>
          <DropdownMenuRadioItem value="device" closeOnClick>本机设备</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="cloud" closeOnClick disabled={!available}>在云端运行</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function CloudWorkspaceDraftPicker({ workspaceId, draftKey, busy }: {
  workspaceId: string; draftKey: string; busy: boolean;
}) {
  const scope = useRemoteHelperScope();
  const { client, organizationId, enabled } = useCloudChatAccess(scope);
  const computers = useDesktopFeature("computers");
  const choice = usePendingComputerStore(state => state.choices[draftKey]);
  if (!enabled || !computers || !scope || !client || !organizationId || workspaceId !== cloudEngineScope(organizationId)) return null;
  const saved = typeof choice === "object" && choice.scope === scope ? choice : undefined;
  return <CloudRunComputerPicker client={client} org={organizationId} scope={scope} busy={busy} workspace
    selected={saved?.computerId ? { id: saved.computerId, label: saved.label } : saved ? null : undefined}
    onSelect={computer => usePendingComputerStore.getState().choose(draftKey, {
      scope, computerId: computer?.id ?? null, label: computer?.label ?? "无电脑",
    })} />;
}

export function CloudRunComputerPicker({ client, org, scope, selected, busy, onSelect, workspace }: {
  client: CloudDirectoryClient;
  org: string; scope: string; selected: CloudRunComputerChoice | null | undefined; busy: boolean;
  workspace?: boolean;
  onSelect: (computer: CloudRunComputerChoice | null) => void;
}) {
  const directory = useQuery(cloudComputerDirectory(client, org, scope));
  const computers = directory.isError ? [] : directory.data?.computers ?? [];
  const fallback = selected === undefined ? newChatComputer(computers, scope) : undefined;
  const current = fallback ?? computers.find(computer => computer.id === selected?.id);
  const status = selected?.registered ? "远程会话" : selected && (directory.isError || (!directory.isFetching && !current)) ? "不可用"
    : current?.online === false ? "离线" : null;
  return <CloudComputerControl client={client} org={org} scope={scope} computers={computers}
    selectedId={selected?.registered ? `registered:${selected.id}` : selected?.id ?? fallback?.id ?? null} label={selected?.label ?? fallback?.label ?? "无电脑"} status={status}
    onRegistered={workspace ? undefined : target => { if (!busy) onSelect(target); }}
    loading={directory.isPending} pending={false} lockedReason={busy ? "请等待此消息发送完成再切换电脑。" : null}
    error={directory.isError ? "无法验证可用的电脑。" : null}
    refresh={() => { if (!directory.isFetching) void directory.refetch(); }}
    clear={() => { if (!busy) onSelect(null); }}
    onSelect={id => {
      const computer = computers.find(entry => entry.id === id && entry.online);
      if (computer && !busy) onSelect({ id: computer.id, label: computer.label });
    }} />;
}
