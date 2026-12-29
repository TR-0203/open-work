import { useId, useState, type ReactNode } from "react";
import { CheckCircle2, ChevronRight, Clock, Gauge, LockKeyhole } from "lucide-react";
import { useNavigate } from "react-router";
import { gatewayExternalBudgetLabel, type GatewayUsageBucket, type GatewayUsageStatus } from "@openwork/types/den/gateway-usage-limits";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  allGatewayUsageBuckets,
  formatGatewayMoney,
  gatewayIncreaseMicroUsd,
  gatewayPercentLeft,
  gatewayUsageLimitGroups,
} from "./gateway-usage-state";
import { useGatewayUsage } from "./use-gateway-usage";
import { GatewayMemberUsageSections, UsageSettingsSection, useGatewayMemberUsage } from "./gateway-member-usage-section";
import { gatewayApprovalKey, useGatewayApprovalDismissals } from "./gateway-usage-approval-store";
import { UsageLimitCard, UsageLimitLocked, UsageLimitRetry, useUsageLimitViewer } from "./usage-limit-card";
import { useOpenOrganizationPage } from "@/react-app/infra/organization-navigation";
import { openAlternativeModelPicker } from "@/app/lib/inference-access";
import { usePlatform } from "@/react-app/kernel/platform";

export const GATEWAY_USAGE_SETTINGS_PATH = "/settings/usage";

const PERIOD_LABELS_ZH: Record<GatewayUsageBucket["timeframe"], string> = {
  day: "今日",
  week: "本周",
  month: "本月",
};

function formatGatewayResetZh(value: string, now = Date.now()): string {
  const ms = Date.parse(value) - now;
  if (ms < 60 * 60_000) {
    const minutes = Math.max(1, Math.round(ms / 60_000));
    return `${minutes} 分钟后重置`;
  }
  if (ms < 24 * 60 * 60_000) {
    const hours = Math.round(ms / (60 * 60_000));
    return `${hours} 小时后重置`;
  }
  return `将于 ${new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric" }).format(new Date(value))} 重置`;
}

export function GatewayResetTime({ value }: { value: string; midSentence?: boolean }) {
  const text = formatGatewayResetZh(value, Date.now());
  return <time dateTime={value} title={new Date(value).toLocaleString()}>{text}</time>;
}

function exhausted(bucket: GatewayUsageBucket) {
  return bucket.usedMicroUsd >= bucket.allowanceMicroUsd;
}

function canAsk(bucket: GatewayUsageBucket) {
  return bucket.allowRequestReset && bucket.canRequestReset && bucket.resetRequestStatus !== "pending" && exhausted(bucket);
}

function longestBlock(buckets: GatewayUsageBucket[]) {
  return [...buckets].sort((a, b) => Date.parse(b.resetAt) - Date.parse(a.resetAt))[0];
}

export function ComposerNoticeCard({ icon, title, detail, actions, children, testId }: {
  icon: ReactNode; title: ReactNode; detail?: ReactNode; actions?: ReactNode; children?: ReactNode; testId?: string;
}) {
  return (
    <section data-testid={testId} className="mx-auto mb-2 flex w-full max-w-3xl flex-col gap-3 rounded-[14px] border border-border bg-background py-3 pe-3 ps-4">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="flex shrink-0 text-foreground [&_svg]:size-4">{icon}</span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="text-[13px] font-medium leading-5 text-foreground">{title}</h2>
          {detail ? <p className="text-xs leading-4 text-muted-foreground">{detail}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function GatewayIncreaseForm({ pending, error, onSubmit, onCancel }: {
  pending: boolean; error: boolean;
  onSubmit: (reason: string) => void;
  onCancel?: () => void;
}) {
  const [reason, setReason] = useState("");
  const id = useId();
  const trimmed = reason.trim();
  return (
    <form className="flex flex-col gap-2" onSubmit={(event) => {
      event.preventDefault();
      if (!pending && trimmed && trimmed.length <= 2000) onSubmit(trimmed);
    }}>
      <label htmlFor={id} className="text-xs font-medium text-foreground">需要提高额度用于什么？</label>
      <Textarea id={id} required maxLength={2000} value={reason} autoFocus onChange={(event) => setReason(event.target.value)} disabled={pending} className="min-h-16" />
      {error ? <p role="alert" className="text-xs text-muted-foreground">无法确认你的申请。请先检查用量后再试。</p> : null}
      <div className="flex items-center justify-end gap-1">
        {onCancel ? <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onCancel}>取消</Button> : null}
        <Button type="submit" size="sm" disabled={pending || !trimmed || trimmed.length > 2000}>{pending ? "正在发送…" : "发送申请"}</Button>
      </div>
    </form>
  );
}

export function GatewayUsageNotice({ state, status, stale, providerName = null, canSwitchProvider = false, sessionId, messageSaved = false, onRetry }: {
  state: "blocked" | "over_limit"; status: GatewayUsageStatus; stale: boolean;
  providerName?: string | null;
  canSwitchProvider?: boolean;
  sessionId?: string;
  messageSaved?: boolean;
  onRetry?: () => void;
}) {
  const navigate = useNavigate();
  const manage = useOpenOrganizationPage(usePlatform().openLink);
  const usage = useGatewayUsage(true);
  const [asking, setAsking] = useState(false);
  const viewer = useUsageLimitViewer();
  const buckets = status.buckets.filter((bucket) => exhausted(bucket) && (state !== "blocked" || bucket.hardLimit));
  const bucket = longestBlock(buckets);
  if (!bucket) return null;
  const seeUsage = <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => navigate(GATEWAY_USAGE_SETTINGS_PATH)}>查看用量</Button>;
  const staleNote = stale ? "无法刷新，当前显示上次已知限额" : null;
  const forProvider = providerName ? `（${providerName}）` : "";
  const switchNote = canSwitchProvider ? <span data-testid="gateway-usage-switch-provider"> 请切换至其他模型提供方的模型以继续工作。</span> : null;

  if (state === "over_limit") {
    return (
      <ComposerNoticeCard testId="gateway-usage-notice" icon={<Gauge />}
        title={`${PERIOD_LABELS_ZH[bucket.timeframe]}额度（${formatGatewayMoney(bucket.allowanceMicroUsd)}）已超出 ${formatGatewayMoney(bucket.usedMicroUsd - bucket.allowanceMicroUsd)}${forProvider}`}
        detail={staleNote ?? <>你可以继续工作。<GatewayResetTime value={bucket.resetAt} /></>}
        actions={seeUsage} />
    );
  }

  const retry = onRetry ? <UsageLimitRetry onRetry={onRetry} /> : null;
  const pendingBucket = buckets.find((item) => item.resetRequestStatus === "pending");
  if (pendingBucket) {
    return (
      <ComposerNoticeCard testId="gateway-usage-notice" icon={<Clock />}
        title={`已申请${PERIOD_LABELS_ZH[pendingBucket.timeframe]}额外 ${formatGatewayMoney(gatewayIncreaseMicroUsd(pendingBucket))} 额度${forProvider}`}
        detail={staleNote ?? <>正在等待管理员审批{switchNote ? "。" : null}{switchNote}</>}
        actions={<>{seeUsage}{retry}</>} />
    );
  }

  const askable = longestBlock(buckets.filter(canAsk));
  const amount = askable ? formatGatewayMoney(gatewayIncreaseMicroUsd(askable)) : null;
  if (asking && askable && amount) {
    return (
      <ComposerNoticeCard testId="gateway-usage-notice" icon={<LockKeyhole />}
        title={`申请${PERIOD_LABELS_ZH[askable.timeframe]}额外 ${amount} 额度${forProvider}`}
        detail="将由管理员审核">
        <div className="ps-7">
          <GatewayIncreaseForm pending={usage.reset.isPending} error={usage.reset.isError}
            onCancel={() => { usage.reset.reset(); setAsking(false); }}
            onSubmit={(reason) => usage.reset.mutate({ bucketId: askable.id, reason }, { onSuccess: () => setAsking(false) })} />
          {retry ? <div className="mt-1 flex justify-end">{retry}</div> : null}
        </div>
      </ComposerNoticeCard>
    );
  }

  return (
    <UsageLimitCard testId="gateway-usage-notice" kind="gateway_budget" saved={messageSaved} onRetry={onRetry}
      title={`${PERIOD_LABELS_ZH[bucket.timeframe]}的 ${formatGatewayMoney(bucket.allowanceMicroUsd)} 额度已用完${forProvider}`}
      reset={staleNote ?? <><GatewayResetTime value={bucket.resetAt} />{switchNote}</>}
      actions={<>
        {viewer.canBuy ? <Button size="sm" onClick={() => manage(viewer.denBaseUrl, "gatewayLimits")}>提高预算</Button>
          : askable && amount ? <Button size="sm" disabled={stale} onClick={() => { usage.reset.reset(); setAsking(true); }}>申请额外 {amount}</Button>
            : <UsageLimitLocked label="向管理员申请更多额度" reason="管理员可以提高你的预算" />}
        {sessionId ? <Button size="sm" variant="ghost" onClick={() => openAlternativeModelPicker(sessionId)}>使用其他模型</Button> : null}
        {seeUsage}
      </>} />
  );
}

function approvedUsageIncreases(status?: GatewayUsageStatus) {
  return (status ? allGatewayUsageBuckets(status) : []).filter((bucket) => bucket.resetRequestStatus === "approved"
    && bucket.extensionMicroUsd > 0 && Date.parse(bucket.resetAt) > Date.now());
}

export function GatewayUsageApprovalNotice() {
  const usage = useGatewayUsage(true);
  const dismissedKeys = useGatewayApprovalDismissals((state) => state.dismissedKeys);
  const dismiss = useGatewayApprovalDismissals((state) => state.dismiss);
  const scopeKey = usage.approvalScopeKey;
  const approved = scopeKey ? approvedUsageIncreases(usage.data).filter((bucket) =>
    !dismissedKeys.includes(gatewayApprovalKey(JSON.stringify([scopeKey, bucket.extensionMicroUsd]), bucket))) : [];
  if (!usage.active || usage.query.isError || !scopeKey || !approved.length) return null;
  const [first] = approved;
  return (
    <div role="status">
      <ComposerNoticeCard testId="gateway-usage-approved-notice" icon={<CheckCircle2 className="text-green-11" />}
        title={`${PERIOD_LABELS_ZH[first.timeframe]}已获批额外 ${formatGatewayMoney(first.extensionMicroUsd)} 额度`}
        detail={<>{PERIOD_LABELS_ZH[first.timeframe]}总额度 {formatGatewayMoney(first.allowanceMicroUsd)}，<GatewayResetTime value={first.resetAt} midSentence /></>}
        actions={<Button size="sm" variant="ghost" className="text-muted-foreground" aria-label="忽略提额批准通知" onClick={() => dismiss(approved.map((bucket) => gatewayApprovalKey(JSON.stringify([scopeKey, bucket.extensionMicroUsd]), bucket)))}>忽略</Button>} />
    </div>
  );
}

export function GatewayUsageMenuItem() {
  const navigate = useNavigate();
  const usage = useGatewayUsage(true);
  if (!usage.authorized) return null;
  const status = usage.data;
  const groups = status ? gatewayUsageLimitGroups(status) : [];
  const external = status?.externalBudgets ?? [];
  const labelled = external.length > 0 || groups.some((group) => group.providerName !== null);
  return (
    <DropdownMenuItem data-testid="gateway-usage-menu-item" className="flex-col items-stretch gap-0.5" onClick={() => navigate(GATEWAY_USAGE_SETTINGS_PATH)}>
      <span className="flex items-center gap-2">
        <Gauge className="size-3.5" />
        <span className="flex-1">用量</span>
        <ChevronRight className="size-3.5 text-muted-foreground" />
      </span>
      {usage.query.isPending ? <Skeleton className="ms-5.5 h-3 w-20" /> : null}
      {usage.query.isError ? <span className="ps-5.5 text-xs text-muted-foreground">限额未验证</span> : null}
      {status && !usage.query.isError && !groups.length && !external.length ? <span className="ps-5.5 text-xs text-muted-foreground">{status.externalBudgets ? "无限额" : "无 OpenWork 限额"}</span> : null}
      {external.map((budget) => <span key={budget.providerId} className="truncate ps-5.5 text-xs text-muted-foreground">{budget.providerName}: {gatewayExternalBudgetLabel(budget)}</span>)}
      {groups.map((group) => (
        <span key={group.key} className={`flex flex-col gap-0.5 ${labelled ? "pt-1" : ""}`} data-testid={group.providerName === null ? "gateway-usage-menu-default" : "gateway-usage-menu-provider"}>
          {labelled ? <span className="truncate ps-5.5 text-xs font-medium text-foreground">{group.providerName ?? (external.length ? "默认 OpenWork 限额" : "默认")}</span> : null}
          {group.buckets.map((bucket) => (
            <span key={bucket.id} className="flex justify-between ps-5.5 text-xs">
              <span className="text-muted-foreground">{PERIOD_LABELS_ZH[bucket.timeframe]}</span>
              <span className="tabular-nums text-foreground">剩余 {gatewayPercentLeft(bucket)}%</span>
            </span>
          ))}
        </span>
      ))}
    </DropdownMenuItem>
  );
}

function LimitRow({ bucket }: { bucket: GatewayUsageBucket }) {
  const left = gatewayPercentLeft(bucket);
  return (
    <div aria-label={`${PERIOD_LABELS_ZH[bucket.timeframe]}用量`} className="flex flex-col gap-2 px-3.5 py-3">
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="text-foreground">{PERIOD_LABELS_ZH[bucket.timeframe]}</span>
        <span className="tabular-nums text-foreground">剩余 {left}%</span>
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{exhausted(bucket) ? <>已用完。<GatewayResetTime value={bucket.resetAt} /></> : <GatewayResetTime value={bucket.resetAt} />}</span>
        <span className="tabular-nums">剩余 {formatGatewayMoney(Math.max(0, bucket.allowanceMicroUsd - bucket.usedMicroUsd))} / {formatGatewayMoney(bucket.allowanceMicroUsd)}</span>
      </div>
      <Progress value={left} aria-label={`${PERIOD_LABELS_ZH[bucket.timeframe]}额度剩余 ${left}%`}
        className="gap-0 [&_[data-slot=progress-indicator]]:bg-foreground [&_[data-slot=progress-track]]:h-1" />
    </div>
  );
}

function RequestRow({ bucket, providerName, asking, onAsk, onCancel, onSubmit, pending, error, disabled }: {
  bucket: GatewayUsageBucket; providerName?: string; asking: boolean; pending: boolean; error: boolean; disabled: boolean;
  onAsk: () => void; onCancel: () => void; onSubmit: (reason: string) => void;
}) {
  const amount = formatGatewayMoney(gatewayIncreaseMicroUsd(bucket));
  const state = bucket.resetRequestStatus === "pending" ? <span className="flex items-center gap-1.5 text-foreground"><Clock className="size-3.5" />已申请额外 {amount}，等待管理员审批</span>
    : canAsk(bucket) ? null
      : bucket.resetRequestStatus === "approved" && bucket.extensionMicroUsd > 0 ? <span className="text-foreground">已增加 {formatGatewayMoney(bucket.extensionMicroUsd)}</span>
        : bucket.resetRequestStatus === "denied" ? <span className="text-muted-foreground">申请已拒绝</span>
          : <span className="text-muted-foreground">额度用完后可发起申请</span>;
  return (
    <div aria-label={`申请提高${PERIOD_LABELS_ZH[bucket.timeframe]}${providerName ? ` ${providerName}` : ""}额度`} className="flex flex-col gap-3 px-3.5 py-2.5">
      <div className="flex min-h-7 items-center gap-3 text-[13px]">
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="text-foreground">{PERIOD_LABELS_ZH[bucket.timeframe]}</span>
          {providerName ? <span className="truncate text-xs text-muted-foreground">{providerName}</span> : null}
        </span>
        <span className="text-xs">{state ?? (asking ? null : <Button size="sm" disabled={disabled} onClick={onAsk}>申请额外 {amount}</Button>)}</span>
      </div>
      {asking && !state ? <GatewayIncreaseForm pending={pending} error={error} onCancel={onCancel} onSubmit={onSubmit} /> : null}
    </div>
  );
}

function TechnicalDetails({ status }: { status: GatewayUsageStatus }) {
  const { coverage } = status;
  const rows: [string, ReactNode][] = [];
  if (coverage.trackingStartedAt) rows.push(["统计起始时间", new Date(coverage.trackingStartedAt).toLocaleString()]);
  if (coverage.historicalCoverage === "unknown" || coverage.historicalUnknownReason != null) rows.push(["此前消费", "未计入"]);
  if (coverage.unpricedRequests > 0) rows.push(["暂未定价的请求数", String(coverage.unpricedRequests)]);
  if ((coverage.incompleteRequests ?? 0) > 0) rows.push(["仍在统计中的请求数", String(coverage.incompleteRequests)]);
  if (typeof coverage.pendingRequests === "number" && coverage.pendingRequests > 0) rows.push(["待统计的请求数", String(coverage.pendingRequests)]);
  rows.push(["正在运行的对话", "完成后计入"]);
  if (coverage.lastSettlementAt) rows.push(["最后更新时间", new Date(coverage.lastSettlementAt).toLocaleString()]);
  return (
    <details className="group text-xs" data-testid="gateway-usage-technical-details">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 text-muted-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none" />技术详情
      </summary>
      <dl className="flex max-w-sm flex-col gap-2 ps-5 pt-3">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function GatewayUsageSettingsView({ onOpenAccount }: { onOpenAccount: () => void }) {
  const usage = useGatewayUsage(true, true);
  const platform = usePlatform();
  const memberUsage = useGatewayMemberUsage();
  const [askingId, setAskingId] = useState<string | null>(null);
  const status = usage.data;
  const external = status?.externalBudgets ?? [];
  const groups = status ? gatewayUsageLimitGroups(status) : [];
  const labelled = external.length > 0 || groups.some((group) => group.providerName !== null);
  const requestable = groups.flatMap((group) => group.buckets.map((bucket) => ({ bucket, providerName: labelled ? group.providerName ?? (external.length ? "默认 OpenWork 限额" : "默认") : undefined })))
    .filter(({ bucket }) => bucket.allowRequestReset);
  const content = !usage.authorized ? (
    <div className="flex flex-col items-start gap-3">
      <p className="text-[13px] text-muted-foreground">登录 OpenWork Cloud 以查看你的用量限额。</p>
      <Button size="sm" variant="outline" onClick={onOpenAccount}>打开账号设置</Button>
    </div>
  ) : usage.query.isPending ? (
    <div role="status" aria-label="正在加载用量限额" className="flex flex-col gap-3">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-28 w-full rounded-xl" />
    </div>
  ) : !status ? (
    <div className="flex flex-col items-start gap-3" role="alert">
      <p className="text-[13px] text-muted-foreground">无法加载你的用量，这并不代表你没有限额。</p>
      <Button size="sm" variant="outline" disabled={usage.query.isFetching} onClick={() => void usage.query.refetch()}>重试</Button>
    </div>
  ) : (
    <>
      {usage.query.isError ? (
        <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
          无法刷新，当前显示上次已知限额。
          <Button size="xs" variant="ghost" disabled={usage.query.isFetching} onClick={() => void usage.query.refetch()}>重试</Button>
        </p>
      ) : null}
      {external.length ? <UsageSettingsSection title="不计入 OpenWork 限额" testId="gateway-provider-managed-budgets">
        {external.map((budget) => <div key={budget.providerId} className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-border px-3.5 py-2 text-[13px] last:border-b-0">
          {budget.portalUrl ? <Button size="xs" variant="link" className="px-0" onClick={() => budget.portalUrl && platform.openLink(budget.portalUrl)}>{budget.providerName}</Button> : <span>{budget.providerName}</span>}
          <span className="text-muted-foreground">{gatewayExternalBudgetLabel(budget)}</span>
        </div>)}
      </UsageSettingsSection> : null}
      {!groups.length && !external.length && !usage.query.isError ? (
        <UsageSettingsSection title="你的限额">
          <div className="px-3.5 py-3 text-[13px] text-foreground">{status.externalBudgets ? "无限额" : "无 OpenWork 限额"}</div>
        </UsageSettingsSection>
      ) : groups.map((group) => (
        <UsageSettingsSection key={group.key}
          testId={group.providerName === null ? "gateway-usage-default-limit" : "gateway-usage-provider-limit"}
          title={!labelled ? "你的限额" : group.providerName ?? (external.length ? "默认 OpenWork 限额" : "默认")}
          detail={external.length ? undefined : !labelled ? "由你的组织设置" : group.providerName === null ? "适用于未单独设置限额的提供方" : `此处仅统计 ${group.providerName} 模型`}>
          {group.buckets.map((bucket) => <LimitRow key={bucket.id} bucket={bucket} />)}
        </UsageSettingsSection>
      ))}
      {requestable.length ? (
        <UsageSettingsSection title="更多额度" detail="每次批准将增加基础额度的 25%">
          {requestable.map(({ bucket, providerName }) => (
            <RequestRow key={bucket.id} bucket={bucket} providerName={providerName} asking={askingId === bucket.id}
              pending={usage.reset.isPending} error={usage.reset.isError} disabled={usage.query.isError || usage.reset.isPending}
              onAsk={() => { usage.reset.reset(); setAskingId(bucket.id); }}
              onCancel={() => { usage.reset.reset(); setAskingId(null); }}
              onSubmit={(reason) => usage.reset.mutate({ bucketId: bucket.id, reason }, { onSuccess: () => setAskingId(null) })} />
          ))}
        </UsageSettingsSection>
      ) : null}
      <TechnicalDetails status={status} />
    </>
  );
  return (
    <div data-testid="gateway-usage-settings" className="flex w-full max-w-3xl flex-col gap-8">
      {content}
      {usage.authorized ? <GatewayMemberUsageSections memberUsage={memberUsage} /> : null}
    </div>
  );
}
