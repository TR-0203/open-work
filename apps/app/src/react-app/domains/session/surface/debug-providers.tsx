/** @jsxImportSource react */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";
import { createClient } from "@/app/lib/opencode";
import { createClientV2, isOpencodeV2BaseUrl } from "@/app/lib/opencode-v2-adapter";
import { getNativeSessionMessages } from "@/app/lib/opencode-session-native";
import type { ModelRef } from "@/app/types";
import { useProviderListQuery } from "@/react-app/infra/provider-list-query";
import { replyModelFromInfo } from "../sync/reply-model";
import type { ModelAvailabilityResolver } from "./model-availability";

function value(input: unknown, key: string): unknown {
  return input && typeof input === "object" ? Reflect.get(input, key) : undefined;
}
function count(input: unknown): number | null {
  return typeof input === "number" && Number.isFinite(input) && input >= 0 ? input : null;
}
function format(input: number | null) { return input === null ? "未上报" : input.toLocaleString(); }

function Rows({ rows }: { rows: readonly (readonly [string, string | number])[] }) {
  return <table className="w-full table-fixed text-xs"><tbody>{rows.map(([label, text]) => (
    <tr key={label} className="border-b border-dls-border/50 last:border-0">
      <th scope="row" className="w-[43%] py-1.5 pr-2 text-left align-top font-normal">{label}</th>
      <td className="break-words py-1.5 text-right align-top font-mono text-dls-text">{text}</td>
    </tr>
  ))}</tbody></table>;
}

export function DebugProviders(props: {
  workspaceId: string;
  workspaceRoot: string;
  sessionId: string;
  threadTitle: string;
  baseUrl: string;
  token: string;
  selectedModel: ModelRef;
  variant: string | null;
  status: string;
  messageCount: number;
  historyComplete: boolean;
  resolveAvailability?: ModelAvailabilityResolver;
  onCopyThread: () => Promise<void>;
}) {
  const [inspection, setInspection] = useState<ModelRef | null>(null);
  const [copying, setCopying] = useState(false);
  const engine = useMemo(() => isOpencodeV2BaseUrl(props.baseUrl)
    ? createClientV2(props.baseUrl, props.workspaceRoot, { token: props.token })
    : createClient(props.baseUrl, props.workspaceRoot, { mode: "openwork", token: props.token }),
  [props.baseUrl, props.workspaceRoot, props.token]);
  const providers = useProviderListQuery({ client: engine, baseUrl: props.baseUrl, directory: props.workspaceRoot });
  const history = useQuery({
    queryKey: ["react-session-debug-thread", props.workspaceId, props.baseUrl, props.sessionId, props.token],
    queryFn: ({ signal }) => getNativeSessionMessages({ opencodeBaseUrl: props.baseUrl, token: props.token }, props.sessionId,
      { limit: 50, signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]) }),
    retry: false,
    refetchInterval: props.status === "idle" ? 5_000 : 2_500,
  });
  const inspected = inspection ?? props.selectedModel;
  const provider = providers.data?.all.find(item => item.id === inspected.providerID);
  const model = provider?.models[inspected.modelID];
  const availability = props.resolveAvailability?.(inspected);
  const connected = providers.data?.connected.includes(inspected.providerID) === true;
  const setup = providers.isError ? "无法验证"
    : !providers.data || availability?.status === "pending" ? "检查中"
    : availability?.status === "unavailable" && availability.reason === "provider_blocked" ? "已被策略阻止"
    : availability?.status === "unavailable" ? availability.reason === "provider_not_connected" ? "未连接" : "模型缺失"
    : !connected ? "未连接" : !model ? "模型缺失" : "已配置";
  const messages = history.data ?? [];
  const replies = messages.filter(message => {
    const identity = replyModelFromInfo(message.info);
    return message.info.role === "assistant" && identity && (
      identity.providerID === inspected.providerID && identity.modelID === inspected.modelID
      || identity.requestedProviderID === inspected.providerID && identity.requestedModelID === inspected.modelID
    );
  }).toSorted((a, b) => a.info.time.created - b.info.time.created);
  const latest = replies.at(-1);
  const info = latest?.info;
  const identity = replyModelFromInfo(info);
  const tokens = value(info, "tokens");
  const cache = value(tokens, "cache");
  const input = count(value(tokens, "input"));
  const output = count(value(tokens, "output"));
  const cacheRead = count(value(cache, "read"));
  const cacheWrite = count(value(cache, "write"));
  const measured = [input, output, cacheRead, cacheWrite, count(value(tokens, "reasoning"))].some(item => item !== null && item > 0);
  const context = input === null || !measured ? null : input + (cacheRead ?? 0) + (cacheWrite ?? 0);
  const limit = model?.limit.context && model.limit.context > 0 ? model.limit.context : null;
  const resolvedLimit = identity?.resolved && identity.providerID
    ? providers.data?.all.find(item => item.id === identity.providerID)?.models[identity.modelID]?.limit.context : limit;
  const requestLimit = resolvedLimit && resolvedLimit > 0 ? resolvedLimit : null;
  const error = value(info, "error");
  const errorName = value(error, "name");
  const httpStatus = count(value(value(error, "data"), "statusCode"));
  const responseObserved = latest?.parts.some(part => (part.type === "text" || part.type === "reasoning") && part.text.length > 0)
    || (output !== null && output > 0);
  const response = history.isError ? "无法验证" : !history.data ? "检查中"
    : error ? "失败" : responseObserved ? "已收到响应" : latest ? "未上报输出" : "近期历史中无响应";
  const completed = count(value(value(info, "time"), "completed"));
  const elapsed = completed !== null && info ? Math.max(0, completed - info.time.created) : null;
  const cost = count(value(info, "cost"));
  const latestUser = messages.filter(item => item.info.role === "user").toSorted((a, b) => a.info.time.created - b.info.time.created).at(-1);
  const providerOptions = [...new Set([props.selectedModel.providerID, ...providers.data?.all.map(item => item.id) ?? [],
    ...messages.flatMap(item => { const model = replyModelFromInfo(item.info); return model?.providerID ? [model.providerID] : []; }),
  ])].filter(Boolean);
  const modelOptions = [...new Set([...(inspected.modelID ? [inspected.modelID] : []), ...Object.keys(provider?.models ?? {})])];
  const rows = [
    ["配置状态", setup],
    ["消息流", response],
    ["上下文窗口", format(limit)],
    ["上次请求上下文", context === null ? "未上报" : `${format(context)}${requestLimit ? ` / ${format(requestLimit)} (${(context / requestLimit * 100).toFixed(1)}%)` : ""}`],
  ] as const;
  const details = [
    ["对话", props.sessionId], ["对话模型", `${props.selectedModel.providerID} / ${props.selectedModel.modelID}`],
    ["变体", props.variant ?? "默认"], ["对话状态", props.status],
    ["来源", provider?.source ?? "未上报"], ["可用模型数", Object.keys(provider?.models ?? {}).length],
    ["可见消息数", props.messageCount], ["历史加载状态", props.historyComplete ? "完整" : "部分"],
    ["检查范围", "最近 50 条引擎消息"],
    ["引擎消息数", messages.length], ["最近保存的提示词", latestUser?.info.id ?? "无"],
    ["近期回复数", replies.length], ["上次回复", info?.id ?? "无"],
    ["上报的模型", identity ? `${identity.providerID ?? "未知"} / ${identity.modelID}` : "未上报"],
    ["路由依据", identity?.resolved ? "由引擎解析" : identity ? "仅请求模型" : "未上报"],
    ["请求上下文上限", format(requestLimit)],
    ["输入 tokens", format(input)], ["输出 tokens", format(output)],
    ["推理 tokens", format(count(value(tokens, "reasoning")))],
    ["缓存读取 / 写入", `${format(cacheRead)} / ${format(cacheWrite)}`],
    ["输出上限", format(model?.limit.output && model.limit.output > 0 ? model.limit.output : null)],
    ["回复耗时", elapsed === null ? "未上报" : `${(elapsed / 1_000).toFixed(1)}s`],
    ["上报费用", cost === null ? "未上报" : `$${cost.toFixed(6)}`],
    ["错误类型", typeof errorName === "string" ? errorName : error ? "未分类" : "无"],
    ["HTTP 状态码", httpStatus ?? "未上报"],
    ["上次检查", history.dataUpdatedAt ? new Date(history.dataUpdatedAt).toLocaleTimeString() : "未检查"],
  ] as const;
  async function copyDetails() {
    try {
      await navigator.clipboard.writeText(JSON.stringify({ thread: props.sessionId,
        inspectedProvider: inspected.providerID, inspectedModel: inspected.modelID,
        observations: Object.fromEntries([...rows, ...details]),
      }, null, 2));
      toast.success("已复制提供商详情");
    } catch { toast.error("无法复制提供商详情，请重试。"); }
  }
  return <div data-testid="session-debug-providers" className="space-y-2 py-2 text-xs">
    <div className="flex items-center justify-between gap-2">
      <span className="truncate text-dls-text" title={props.sessionId}>{props.threadTitle || "当前对话"}</span>
      <Button variant="link" size="xs" className="shrink-0 px-0 text-xs" disabled={copying} title="复制完整对话内容（包含可读的工具详情）"
        onClick={async () => { setCopying(true); try { await props.onCopyThread(); } finally { setCopying(false); } }}>复制对话</Button>
    </div>
    <Select value={inspection ? inspected.providerID : "__focused_thread__"} onValueChange={id => {
      if (!id || id === "__focused_thread__") { setInspection(null); return; }
      setInspection({ providerID: id, modelID: id === props.selectedModel.providerID ? props.selectedModel.modelID
        : Object.keys(providers.data?.all.find(item => item.id === id)?.models ?? {})[0] ?? "" });
    }}>
      <SelectTrigger aria-label="检查提供商" size="sm" className="w-full rounded-lg text-xs"><SelectValue>{inspection ? provider?.name ?? inspected.providerID : `跟随对话（${provider?.name ?? props.selectedModel.providerID}）`}</SelectValue></SelectTrigger>
      <SelectContent><SelectItem value="__focused_thread__">跟随对话（{props.selectedModel.providerID}）</SelectItem>
        {providerOptions.map(id => <SelectItem key={id} value={id}>{providers.data?.all.find(item => item.id === id)?.name ?? id}</SelectItem>)}
      </SelectContent>
    </Select>
    <Select value={inspected.modelID || null} onValueChange={id => { if (id) setInspection({ providerID: inspected.providerID, modelID: id }); }}>
      <SelectTrigger aria-label="检查模型" size="sm" className="w-full rounded-lg text-xs"><SelectValue placeholder="暂无可用模型">{model?.name ?? (inspected.modelID || undefined)}</SelectValue></SelectTrigger>
      <SelectContent>{modelOptions.map(id => <SelectItem key={id} value={id}>{provider?.models[id]?.name ?? id}</SelectItem>)}</SelectContent>
    </Select>
    <div title="上下文为上次上报的输入与缓存 token 之和。配置状态不验证凭据；响应依据来自当前对话。"><Rows rows={rows} /></div>
    {history.isError || providers.isError ? <div className="text-destructive">无法验证提供商详情，请刷新重试。</div> : null}
    <div className="flex justify-between gap-2">
      <Button variant="link" size="xs" className="px-0 text-xs" onClick={() => { void providers.refetch(); void history.refetch(); }} disabled={history.isFetching || providers.isFetching}>刷新提供商详情</Button>
      <Button variant="link" size="xs" className="px-0 text-xs" onClick={() => void copyDetails()}>复制提供商详情</Button>
    </div>
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group w-full justify-start gap-1 px-0 text-xs" />}>
        <ChevronRight className="size-3 transition-transform group-data-panel-open:rotate-90" /> 对话详情
      </CollapsibleTrigger>
      <CollapsibleContent><Rows rows={details} /></CollapsibleContent>
    </Collapsible>
  </div>;
}

export function DebugWorkspaceProviders(props: { workspaceRoot: string; baseUrl: string; token: string }) {
  const engine = useMemo(() => isOpencodeV2BaseUrl(props.baseUrl)
    ? createClientV2(props.baseUrl, props.workspaceRoot, { token: props.token })
    : createClient(props.baseUrl, props.workspaceRoot, { mode: "openwork", token: props.token }),
  [props.baseUrl, props.workspaceRoot, props.token]);
  const providers = useProviderListQuery({ client: engine, baseUrl: props.baseUrl, directory: props.workspaceRoot });
  const connected = new Set(providers.data?.connected ?? []);
  const list = (providers.data?.all ?? []).toSorted((a, b) =>
    Number(connected.has(b.id)) - Number(connected.has(a.id)) || a.name.localeCompare(b.name));
  return <div data-testid="session-debug-workspace-providers" className="space-y-2 py-2 text-xs">
    <div className="flex items-center justify-between gap-2">
      <span className="text-dls-text">未选择对话</span>
      <Button variant="link" size="xs" className="px-0 text-xs" disabled={providers.isFetching} onClick={() => void providers.refetch()}>刷新提供商</Button>
    </div>
    {providers.isError ? <div className="text-destructive">无法加载提供商，请刷新重试。</div>
      : !providers.data ? <div>检查中</div>
      : <Rows rows={[
        ["已连接提供商", `${connected.size} / ${list.length}`],
        ...list.map(item => [item.name || item.id,
          `${connected.has(item.id) ? "已连接" : "未连接"} · ${Object.keys(item.models).length} 个模型`] as const),
      ]} />}
  </div>;
}
