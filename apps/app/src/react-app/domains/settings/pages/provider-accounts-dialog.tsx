import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TextInput } from "@/react-app/design-system/text-input";
import { accountMethod, ProviderAccessError, type ProviderAccount } from "@/react-app/infra/provider-accounts";
import type { AiSettingsViewProps, ConnectedProvider } from "./ai-view";

export function ProviderAccountsDialog({ provider, settings, onClose }: {
  provider: ConnectedProvider;
  settings: Pick<AiSettingsViewProps, "canAddProviders" | "onChangeAccount" | "onAddAccount" | "busy" | "providerAuthBusy">;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const busy = pending || settings.providerAuthBusy || settings.busy;
  const change = async (account: ProviderAccount, label?: string) => {
    if (busy || !settings.onChangeAccount) return;
    setPending(true);
    setFailure("");
    try {
      await settings.onChangeAccount(provider.id, account.id, label);
      setEditing(null);
    } catch (error) {
      setFailure(error instanceof ProviderAccessError ? error.message : "无法更新此账号，请刷新列表后重试。");
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent showCloseButton={!pending}>
        <DialogTitle>{provider.name} 账号</DialogTitle>
        <div className="max-h-[55vh] overflow-y-auto divide-y divide-dls-border">
          {provider.accounts?.map((account, index) => (
            <div key={account.id} className="flex flex-wrap items-center gap-2 py-3">
              {editing === account.id ? (
                <form className="w-full space-y-3" onSubmit={event => { event.preventDefault(); void change(account, name.trim()); }}>
                  <TextInput label="账号名称" value={name} onChange={event => setName(event.currentTarget.value)}
                    maxLength={64} disabled={busy} autoComplete="off" />
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setEditing(null)}>取消</Button>
                    <Button type="submit" size="sm" disabled={busy || !name.trim() || name.trim() === account.label}>保存名称</Button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium" title={account.label}>{account.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {accountMethod(provider.id, account)}{account.needsAuth ? " · 需要处理" : ""}{index === 0 ? " · 当前使用" : ""}
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" disabled={busy} aria-label={`重命名 ${account.label}`}
                    onClick={() => { setFailure(""); setName(account.label); setEditing(account.id); }}>重命名</Button>
                  {index !== 0 && <Button variant="outline" size="sm" disabled={busy || !!editing} aria-label={`使用 ${account.label}`}
                    onClick={() => void change(account)}>使用此账号</Button>}
                </>
              )}
            </div>
          ))}
        </div>
        {provider.environment && <p className="break-words text-xs text-muted-foreground">同时由 {provider.environment} 配置</p>}
        {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
        <Button variant="outline" disabled={busy || !settings.canAddProviders} onClick={() => {
          onClose();
          settings.onAddAccount?.(provider.id);
        }}>添加其他账号</Button>
      </DialogContent>
    </Dialog>
  );
}
