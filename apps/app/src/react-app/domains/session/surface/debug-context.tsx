/** @jsxImportSource react */
import { useMemo } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import { unwrap } from "@/app/lib/opencode";
import { createClientV2, type SessionContextUsage } from "@/app/lib/opencode-v2-adapter";
import { useSessionActivityStore } from "../status/session-activity-store";
import { sessionContextKey, sessionHistoryCredential } from "../sync/session-sync";

const categoryNames: Record<string, string> = {
  baseline: "系统指令", chat: "对话", compaction: "早期摘要",
  files: "文件", shell: "Shell", codemode: "代码执行", cm_catalog: "工具定义",
  mcp: "MCP 工具", media: "媒体", reasoning: "推理", agents: "子智能体",
  agents_global: "全局指令", agents_local: "项目指令", skills: "技能", notices: "通知",
};

function ContextWindow({ usage }: { usage: SessionContextUsage }) {
  const { measured, limit, compactionTrigger } = usage.window;
  const used = measured || usage.estimatedTotal;
  const percent = limit > 0 && used > 0 ? 100 * used / limit : null;
  return <>
    <div className="flex items-center justify-between gap-2 text-dls-text">
      <span>{used > 0 ? <>
        {used.toLocaleString()}{limit > 0 ? ` / ${limit.toLocaleString()}` : ""} tokens
      </> : "等待首次测量"}</span>
      {percent !== null && <strong>{percent.toFixed(1)}%</strong>}
    </div>
    {percent !== null && <Progress aria-label="已用上下文" value={Math.min(100, percent)} className="[&_[data-slot=progress-track]]:h-1.5" />}
    <div className="flex flex-wrap justify-between gap-x-2">
      <span>{measured > 0 ? "上次实测输入" : "估算输入"}</span>
      <span>{usage.compactionCount.toLocaleString()} 次压缩</span>
    </div>
    {compactionTrigger ? <div className="flex justify-between gap-2">
      <span>自动压缩阈值（若启用）</span><span>{compactionTrigger.toLocaleString()} tokens</span>
    </div> : null}
  </>;
}

function ContextBreakdown({ usage }: { usage: SessionContextUsage }) {
  const categories = usage.buckets.filter(bucket => bucket.tokens > 0).sort((a, b) => b.tokens - a.tokens);
  if (!categories.length) return null;
  return <div className="border-t border-dls-border pt-1">
    <div className="flex justify-between py-1"><span>主要来源</span><span>估算 tokens</span></div>
    {categories.map(bucket => {
      const row = <>
        <span className="truncate">{categoryNames[bucket.id] ?? bucket.id.replaceAll("_", " ")}</span>
        <span className="ml-auto tabular-nums">{bucket.tokens.toLocaleString()}</span>
      </>;
      return bucket.items.length ? <Collapsible key={bucket.id}>
        <CollapsibleTrigger render={<Button variant="ghost" size="sm" className="group h-6 w-full justify-start gap-1 rounded-sm px-0 text-[11px] font-normal text-dls-text" />}>
          <ChevronRight className="size-3 transition-transform group-data-panel-open:rotate-90" />{row}
        </CollapsibleTrigger>
        <CollapsibleContent>
          {bucket.items.slice(0, 3).map((item, index) => (
            <div key={index} className="flex justify-between gap-2 py-0.5 pl-4">
              <span className="min-w-0 break-all">{item.label}</span>
              <span className="tabular-nums">{item.tokens.toLocaleString()}</span>
            </div>
          ))}
        </CollapsibleContent>
      </Collapsible> : <div key={bucket.id} className="flex h-6 items-center gap-1 pl-4 text-dls-text">{row}</div>;
    })}
    <div className="pt-1">估算值可能与实测输入存在差异。</div>
  </div>;
}

export function DebugContext(props: {
  baseUrl: string;
  token: string;
  workspaceRoot: string;
  workspaceId: string;
  sessionId: string;
  status: string;
  messageCount: number;
}) {
  const { baseUrl, token, workspaceRoot, workspaceId, sessionId, status, messageCount } = props;
  const client = useMemo(() => createClientV2(baseUrl, workspaceRoot, { token }), [baseUrl, token, workspaceRoot]);
  const compacting = useSessionActivityStore(state => state.recordsByWorkspaceId[workspaceId]?.[sessionId]?.compacting);
  const outcome = useSessionActivityStore(state => state.recordsByWorkspaceId[workspaceId]?.[sessionId]?.compactionOutcome);
  const busy = status !== "idle";
  const compact = useMutation({
    mutationFn: (_previousCount: number) => client.session.summarize({ sessionID: sessionId }).then(unwrap),
    retry: false,
    onMutate: () => useSessionActivityStore.getState().setCompacting(workspaceId, sessionId, false),
  });
  const waitingForEvent = (updatedAt: number, count?: number) => compact.isSuccess && !outcome
    && count === compact.variables && updatedAt < compact.submittedAt + 30_000;
  const usage = useQuery({
    queryKey: [...sessionContextKey(workspaceId, sessionId), baseUrl, sessionHistoryCredential(token), busy],
    queryFn: ({ signal }) => client.sessionContextUsage({ sessionID: sessionId }, { signal }).then(unwrap),
    retry: false,
    gcTime: 0,
    refetchInterval: ({ state }) => busy || compacting || waitingForEvent(state.dataUpdatedAt, state.data?.compactionCount) ? 5_000 : false,
  });

  if (usage.isPending) return <div className="py-2" role="status">正在检查上下文…</div>;
  if (usage.isError) return <div className="flex items-center justify-between gap-2 py-2">
    <span role="alert">此会话的上下文用量不可用。</span>
    <Button variant="outline" size="sm" onClick={() => void usage.refetch()}>重试</Button>
  </div>;
  const pending = compact.isPending || compacting || waitingForEvent(usage.dataUpdatedAt, usage.data.compactionCount);
  const confirmed = compact.isSuccess && usage.data.compactionCount > compact.variables;
  return <div className="space-y-1.5 py-1.5 text-[11px] tabular-nums">
    <ContextWindow usage={usage.data} />
    <div className="flex items-center justify-between gap-2 pb-0.5">
      <span role="status" aria-live="polite">
        {compacting ? "正在总结较早的消息…" : pending ? "正在请求压缩…"
          : outcome === "failed" || compact.isError ? "压缩失败，请重试。"
          : busy ? "请等待当前回复完成。"
          : !messageCount ? "请先开始对话。"
          : outcome === "completed" || confirmed ? "压缩完成。"
          : compact.isSuccess ? "未收到确认。"
          : "总结较早的消息。"}
      </span>
      <Button size="sm" variant="outline" className="h-7 shrink-0 px-2 text-[11px]"
        disabled={busy || !messageCount || pending} onClick={() => compact.mutate(usage.data.compactionCount)}>
        {pending ? "正在压缩…" : "立即压缩"}
      </Button>
    </div>
    <ContextBreakdown usage={usage.data} />
  </div>;
}
