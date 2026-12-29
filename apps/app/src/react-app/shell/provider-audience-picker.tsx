import { useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, CircleCheck, Lock, UserRound, Users } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { AudienceRecipients } from "../domains/settings/pages/library-share-page";
import { emptyLibraryAudience, libraryAudienceName } from "../domains/settings/library-sharing";
import { providerAccess, type ModelSelection } from "../domains/settings/provider-share/provider-access";
import { ProviderModelPicker } from "../domains/settings/provider-share/provider-model-picker";
import { createDenClient, DenApiError, isDenSessionSnapshotCurrent, readDenSettings } from "@/app/lib/den";
import { useOpenOrganizationPage } from "@/react-app/infra/organization-navigation";
import { usePlatform } from "@/react-app/kernel/platform";
import { useDenAuth } from "@/react-app/kernel/den-auth-context";
import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/sonner";
import type { SecretFieldHandle } from "@/components/secret-field";
import { SecretTextInput } from "@/react-app/design-system/secret-text-input";
import { ProviderIcon } from "@/react-app/design-system/provider-icon";
import { DenReauthNotice } from "../domains/cloud/den-reauth-notice";
import { CloudSessionProvider } from "../domains/settings/cloud/cloud-session-provider";
import { useDenSession } from "../domains/settings/cloud/use-den-session";
import { DenSignedOutPanel } from "../domains/settings/pages/cloud-account-view";
import { shareLockedLine, type SharedProviderArrival } from "../domains/settings/provider-share/device-provider-share";
import { availableProviders, type ProviderChoice } from "../domains/settings/provider-share/provider-choices";

export type ProviderAudienceActions = {
  startOnTeam: boolean;
  signIn?: ReactNode;
  teamReturnPath: string;
  onAccount: () => void;
  allowed: (id: string) => boolean;
  onAdded: (id: string, created: { inferenceProviderId: string; name: string }) => Promise<SharedProviderArrival>;
};

type Props = ProviderAudienceActions & {
  personal: ProviderChoice[];
  onPersonal: (id: string) => void;
  onConnected?: (providerId: string) => void;
  onClose: () => void;
  error: string | null;
};

function ChatSignIn({ returnPath }: { returnPath: string }) {
  const platform = usePlatform();
  const session = useDenSession({ developerMode: false, openLink: (url) => platform.openLink(url) });
  return <DenSignedOutPanel {...session} teamReturnPath={returnPath} />;
}

export function ProviderAudiencePicker(props: Props) {
  const manage = useOpenOrganizationPage(usePlatform().openLink);
  const auth = useDenAuth();
  const { activeOrgId: orgId, activeOrgName, baseUrl, apiBaseUrl, authToken } = readDenSettings();
  const org = activeOrgName?.trim() ?? "";
  const client = useMemo(() => createDenClient({ baseUrl, apiBaseUrl, token: authToken }), [baseUrl, apiBaseUrl, authToken]);
  const [team, setTeam] = useState(props.startOnTeam);
  const [selected, select] = useState<ProviderChoice | null>(null);
  const [query, search] = useState("");
  const [all, expand] = useState(false);
  const [busy, setBusy] = useState(false);
  const canCheck = auth.isSignedIn && !!orgId && !!org && !!auth.user && !!authToken;
  const catalog = useQuery({
    queryKey: ["den", "team-provider-catalog", baseUrl, apiBaseUrl, orgId, auth.user?.id],
    queryFn: () => {
      if (!orgId) throw new Error("请先选择一个组织。");
      return client.teamProviderCatalog(orgId);
    },
    enabled: team && canCheck,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const options = catalog.data;
  const choices = availableProviders(
    team
      ? (options?.providers ?? []).flatMap((p) =>
          p.status === "shareable" && props.allowed(p.providerId) ? [{ id: p.providerId, name: p.name }] : [],
        )
      : props.personal,
    query,
    all,
  );
  const ready = !team || (canCheck && !catalog.isError && options?.canShare);
  const close = () => {
    if (!busy) props.onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={!busy}
        className="flex max-h-[min(680px,90dvh)] flex-col gap-0 overflow-y-auto"
      >
        {selected && ready && orgId ? (
          <TeamProviderForm
            provider={selected}
            orgId={orgId}
            org={org}
            verify={!!options?.verificationRequired}
            busy={busy}
            setBusy={setBusy}
            back={() => select(null)}
            onClose={props.onClose}
            onAdded={props.onAdded}
            onConnected={props.onConnected}
          />
        ) : (
          <>
            <DialogTitle className="mb-5 leading-snug">添加提供方</DialogTitle>
            <Tabs
              value={team ? "team" : "personal"}
              onValueChange={(value) => {
                setTeam(value === "team");
                select(null);
                search("");
                expand(false);
              }}
            >
              <TabsList
                aria-label="谁可以使用此提供方？"
                className="grid h-auto! w-full grid-cols-1 rounded-xl bg-secondary p-0.5 min-[380px]:grid-cols-[2fr_3fr]"
              >
                <TabsTrigger value="personal" className="h-8 gap-1.5 px-1.5 data-active:shadow-sm">
                  <UserRound />
                  仅自己可用
                </TabsTrigger>
                <TabsTrigger value="team" className="h-8 gap-1.5 px-1.5 data-active:shadow-sm">
                  <Users />
                  整个组织可用
                </TabsTrigger>
              </TabsList>
            </Tabs>
            {!team && props.error ? (
              <p role="alert" className="mt-3 text-destructive">
                {props.error}
              </p>
            ) : null}
            {ready ? (
              <>
                <p className="mb-4 mt-2 text-muted-foreground">
                  {team
                    ? `为 ${org} 测试连接，然后选择谁可以使用它。`
                    : "仅你自己可以在此设备上使用此连接。"}
                </p>
                <Command items={choices.items} value={query} onValueChange={search} filter={null}>
                  <div className="rounded-xl border border-border focus-within:border-ring">
                    <CommandInput type="search" aria-label="搜索提供方" placeholder="搜索提供方" />
                  </div>
                  <CommandList className="mt-2 min-h-0 overflow-y-auto not-empty:p-0">
                    {(provider: ProviderChoice) => (
                      <CommandItem
                        key={provider.id}
                        value={provider.id}
                        aria-label={provider.name}
                        className="min-h-11 gap-3 rounded-lg px-2 font-medium sm:min-h-11"
                        onClick={() => (team ? select(provider) : props.onPersonal(provider.id))}
                      >
                        <ProviderIcon providerId={provider.id} providerName={provider.name} size={20} />
                        <span className="min-w-0 flex-1 truncate">{provider.name}</span>
                        <ChevronRight className="size-4 text-muted-foreground" />
                      </CommandItem>
                    )}
                  </CommandList>
                </Command>
                {!choices.items.length ? (
                  <p className="py-4 text-muted-foreground" role="status">
                    {query.trim() ? "没有匹配的提供方。" : "暂无可添加的其他提供方。"}
                  </p>
                ) : null}
                {choices.more ? (
                  <Button
                    variant="ghost"
                    className="mt-2 h-10 justify-between rounded-none border-x-0 border-b-0 border-t border-border px-2 pt-2 text-muted-foreground"
                    onClick={() => expand(true)}
                  >
                    全部提供方
                    <ChevronRight />
                  </Button>
                ) : null}
                {team && (all || !choices.items.length) ? (
                  <Button variant="link" onClick={() => manage(baseUrl, "gatewayProviders", close)}>
                    在 AI Gateway 中进行高级配置
                  </Button>
                ) : null}
              </>
            ) : !auth.isSignedIn ? (
              <div className="mt-4">
                {props.signIn ?? (
                  <CloudSessionProvider>
                    <ChatSignIn returnPath={props.teamReturnPath} />
                  </CloudSessionProvider>
                )}
              </div>
            ) : !canCheck ? (
              <Button
                variant="outline"
                className="mt-5"
                onClick={() => {
                  close();
                  props.onAccount();
                }}
              >
                选择组织
              </Button>
            ) : catalog.isPending ? (
              <p role="status" className="mt-4 text-muted-foreground">
                正在检查权限…
              </p>
            ) : catalog.isError ? (
              <div className="mt-4" role="alert">
                无法加载 {org} 的提供方。{" "}
                <Button variant="link" onClick={() => void catalog.refetch()}>
                  重试
                </Button>
              </div>
            ) : (
              <p className="mt-4 flex items-center gap-2 text-muted-foreground">
                <Lock className="size-4 shrink-0" />
                {options?.blocker === "gateway_unavailable"
                  ? "需要由管理员先配置 AI Gateway。"
                  : shareLockedLine(options?.managerName ?? null, org)}
              </p>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function providerTestError(code: string | null) {
  switch (code) {
    case "invalid_credential":
    case "provider_authentication_failed":
      return "提供方拒绝了此密钥。请粘贴有效密钥后重试。";
    case "provider_permission_denied":
    case "model_not_found":
      return "此密钥无权使用该模型。请选择其他模型并重新粘贴密钥。";
    case "insufficient_credit":
      return "该账号余额不足。请向你的提供方检查账单状态。";
    case "rate_limited":
      return "请求过于频繁。请等待几分钟后再测试。";
    default:
      return "无法验证连接，未保存任何内容。请重试或选择其他模型。";
  }
}

function TeamProviderForm({
  provider,
  orgId,
  org,
  busy,
  setBusy,
  back,
  verify,
  onAdded,
  onConnected,
  onClose,
}: Pick<Props, "onAdded" | "onConnected" | "onClose"> & {
  provider: ProviderChoice;
  orgId: string;
  org: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  back: () => void;
  verify: boolean;
}) {
  const cache = useQueryClient();
  const [initial, setInitial] = useState(readDenSettings);
  const [verification, setVerification] = useState(verify);
  const [hasKey, setHasKey] = useState(false);
  const [error, setError] = useState("");
  const manage = useOpenOrganizationPage(usePlatform().openLink);
  const field = useRef<SecretFieldHandle>(null);
  const testedKey = useRef<string | null>(null);
  const [testedModel, setTestedModel] = useState<{ id: string; name: string } | null>(null);
  const [selectedModel, setSelectedModel] = useState("");
  const [audience, setAudience] = useState(emptyLibraryAudience);
  const [selection, setSelection] = useState<ModelSelection>([]);
  const auth = useDenAuth();
  const [uncertain, setUncertain] = useState(false);
  const client = useMemo(
    () => createDenClient({ baseUrl: initial.baseUrl, apiBaseUrl: initial.apiBaseUrl, token: initial.authToken }),
    [initial],
  );
  const catalog = useQuery({
    queryKey: ["den", "provider-test-models", initial.baseUrl, initial.apiBaseUrl, orgId, provider.id],
    queryFn: () => client.providerTestModels(orgId, provider.id),
    enabled: !verification,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const directory = useQuery({
    queryKey: ["den", "provider-directory", initial.baseUrl, initial.apiBaseUrl, orgId, auth.user?.id],
    queryFn: () => client.getLibraryOrgDirectory(orgId),
    enabled: !!testedModel,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const access = providerAccess(audience, selection, directory.isError ? undefined : directory.data);
  const models = catalog.data ?? [];
  const model = selectedModel ? models.find((entry) => entry.id === selectedModel) : models[0];
  const reset = () => {
    testedKey.current = null;
    setAudience(emptyLibraryAudience);
    setSelection([]);
    setTestedModel(null);
    setError("");
  };
  const submit = async (step: "test" | "save") => {
    if (busy || verification || uncertain) return;
    if (!isDenSessionSnapshotCurrent(initial) || initial.activeOrgId !== orgId || !initial.authToken) {
      setError("你的账号或组织已变更。请关闭此窗口并重新开始。");
      return;
    }
    const testing = step === "test";
    if (!testing && !testedModel) return;
    const key = testing ? field.current?.take().trim() : testedKey.current;
    if (!key) return setError("请输入 API Key。");
    setError("");
    setBusy(true);
    try {
      if (testing) {
        if (!model) return;
        await client.testTeamProvider(orgId, provider.id, model.id, key);
        if (!isDenSessionSnapshotCurrent(initial)) {
          setError("你的账号已变更。请关闭此窗口并重新开始。");
          return;
        }
        testedKey.current = key;
        setTestedModel(model);
        setSelection([model.id]);
        return;
      }
      if (!access) return;
      const created = await client.addTeamProvider(orgId, provider, key, access.grants);
      testedKey.current = null;
      void cache.invalidateQueries({ queryKey: ["den", "device-share-options"] });
      void cache.invalidateQueries({ queryKey: ["den", "team-provider-catalog"], refetchType: "none" });
      if (!isDenSessionSnapshotCurrent(initial)) return;
      onClose();
      const modelLabel =
        selection === "all"
          ? "所有支持的模型"
          : selection.length === 1
            ? (models.find((item) => item.id === selection[0])?.name ?? "1 个模型")
            : `${selection.length} 个模型`;
      toast.success(`已添加 ${provider.name}`, {
        description: `已将 ${modelLabel} 分享给${audience.orgWide ? ` ${org} 的所有人` : libraryAudienceName(audience)}。`,
      });
      if (!access.includesMe) return;
      const pending = () => {
        if (isDenSessionSnapshotCurrent(initial))
          toast.info("已添加提供方。请同步组织的提供方以检查此设备上的可用状态。");
      };
      void onAdded(provider.id, created).then((result) => {
        if (result.status === "pending") pending();
      }, pending);
      onConnected?.(created.inferenceProviderId);
    } catch (cause) {
      const code = cause instanceof DenApiError ? cause.code : null;
      if (code === "reauth") {
        reset();
        setVerification(true);
      } else if (code === "already_shared") {
        reset();
        setUncertain(true);
        setError(`${org} 已添加过此提供方。`);
      } else if (cause instanceof DenApiError && cause.status === 403) {
        reset();
        setError("请联系管理员添加此提供方。");
      } else if (testing) {
        setError(providerTestError(code));
      } else {
        reset();
        setUncertain(true);
        setError("无法确认保存结果。请在重试前检查 AI Gateway。");
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <DialogTitle className="mb-5 flex items-center gap-2 pr-8 leading-snug">
        <Button
          disabled={busy}
          variant="ghost"
          size="icon-sm"
          className="-ml-2"
          aria-label={testedModel ? "更改密钥或模型" : "返回提供方列表"}
          onClick={testedModel ? reset : back}
        >
          <ArrowLeft />
        </Button>
        <ProviderIcon providerId={provider.id} size={20} />
        添加 {provider.name}
      </DialogTitle>
      {uncertain ? (
        <>
          <p role="alert" className="text-pretty">
            {error}
          </p>
          <Button
            className="mt-5 self-end"
            onClick={() => manage(initial.baseUrl, "gatewayProviders", onClose)}
          >
            检查 AI Gateway
          </Button>
        </>
      ) : verification ? (
        <DenReauthNotice
          title="请验证身份以添加提供方"
          description="请在浏览器中完成验证，然后返回此处测试密钥。"
          onCancel={back}
          onVerified={async (_, commitSession) => {
            commitSession();
            setInitial(readDenSettings());
            setVerification(false);
          }}
        />
      ) : (
        <>
          {testedModel ? (
            <>
              <p className="flex items-center gap-2 text-sm" role="status">
                <CircleCheck className="size-4 shrink-0 text-green-11" />
                {testedModel.name} 已响应。目前尚未保存任何内容。
              </p>
              <h3 id="provider-access" className="mb-2 mt-5 font-medium">
                谁可以在 {org} 使用 {provider.name}？
              </h3>
              <div className="flex items-center justify-between gap-3 border-b border-border py-2.5">
                <label htmlFor="provider-everyone">组织内所有人</label>
                <Switch
                  id="provider-everyone"
                  aria-label="组织内所有人"
                  checked={audience.orgWide}
                  disabled={busy}
                  onCheckedChange={(orgWide) => setAudience((current) => ({ ...current, orgWide }))}
                />
              </div>
              {audience.orgWide ? (
                <p className="mt-2 text-xs text-muted-foreground">包括 {org} 当前及未来的所有成员。</p>
              ) : directory.isError ? (
                <div role="alert" className="mt-2">
                  无法加载团队和成员。{" "}
                  <Button variant="link" onClick={() => void directory.refetch()}>
                    重试
                  </Button>
                </div>
              ) : !directory.data ? (
                <p role="status" className="mt-3 text-muted-foreground">
                  正在加载团队和成员…
                </p>
              ) : (
                <AudienceRecipients
                  directory={directory.data}
                  audience={audience}
                  setAudience={setAudience}
                  busy={busy}
                  includeSelf
                />
              )}
              <ProviderModelPicker
                tested={testedModel}
                models={models}
                selection={selection}
                onChange={setSelection}
                disabled={busy}
              />
              <p className="mt-3 text-pretty text-muted-foreground">
                AI Gateway 会加密存储此密钥，成员无法查看。{provider.name} 将向密钥所属账号计费。
              </p>
            </>
          ) : (
            <>
              <SecretTextInput
                id="team-provider-key"
                label={`${provider.name} API Key`}
                placeholder="粘贴 API Key"
                handleRef={field}
                disabled={busy}
                onValueChange={(value) => {
                  setHasKey(value);
                  if (value) setError("");
                }}
              />
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">测试模型</span>
                {catalog.isPending ? (
                  <span role="status">正在加载模型…</span>
                ) : catalog.isError ? (
                  <Button variant="outline" onClick={() => void catalog.refetch()}>
                    重新加载模型
                  </Button>
                ) : !models.length ? (
                  <span>没有兼容的模型</span>
                ) : (
                  <Select
                    items={models.map((item) => ({ value: item.id, label: item.name }))}
                    value={model?.id ?? null}
                    disabled={busy}
                    onValueChange={(id) => {
                      setSelectedModel(id ?? "");
                      setError("");
                    }}
                  >
                    <SelectTrigger aria-label="测试模型" className="max-w-full min-w-0 rounded-lg sm:max-w-64">
                      <SelectValue className="truncate" />
                    </SelectTrigger>
                    <SelectContent>
                      {models.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              <p className="mt-3 text-pretty text-muted-foreground">
                Den 将使用你的密钥发送一条简短的测试提示词，{provider.name} 可能会为此产生费用。测试不会保存你的密钥，也不会向任何人授予访问权限。
              </p>
            </>
          )}
          {error ? (
            <p className="mt-2 text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              取消
            </Button>
            {testedModel ? (
              <Button
                key="save"
                className="min-w-0 shrink"
                data-testid="add-organization-provider"
                disabled={busy || !access}
                onClick={() => void submit("save")}
              >
                <span className="truncate">
                  {busy
                    ? "添加中…"
                    : audience.orgWide
                      ? "为所有人添加"
                      : access
                        ? `为 ${libraryAudienceName(audience)} 添加`
                        : "添加提供方"}
                </span>
              </Button>
            ) : (
              <Button key="test" disabled={!hasKey || !model || busy || catalog.isError} onClick={() => void submit("test")}>
                {busy ? "测试中…" : "测试连接"}
              </Button>
            )}
          </div>
        </>
      )}
    </>
  );
}
