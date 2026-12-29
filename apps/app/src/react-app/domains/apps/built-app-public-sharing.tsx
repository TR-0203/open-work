import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ExternalLink, Lock } from "lucide-react";
import { DenApiError, type DenBuiltMcpAppPublicSharing, type DenClient } from "@/app/lib/den";
import { openDesktopUrl } from "@/app/lib/desktop";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function BuiltAppPublicSharing({ client, orgId, appId }: {
  client: DenClient;
  orgId: string;
  appId: string;
}) {
  const dialogInstanceId = useId();
  const queryClient = useQueryClient();
  const queryKey = ["built-app-public-sharing", orgId, appId, dialogInstanceId];
  const query = useQuery({
    queryKey,
    queryFn: () => client.getBuiltMcpAppPublicSharing(orgId, appId),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const mutation = useMutation({
    mutationFn: (body: { public: boolean; expectedRevisionId: string }) => client.setBuiltMcpAppPublicSharing(orgId, appId, body),
    retry: false,
  });
  const [linkStatus, setLinkStatus] = useState<"copied" | "copy-failed" | "open-failed" | null>(null);

  function changeSharing(makePublic: boolean, expectedRevisionId: string) {
    setLinkStatus(null);
    mutation.mutate({ public: makePublic, expectedRevisionId }, {
      onSuccess: (sharing) => queryClient.setQueryData(queryKey, sharing),
    });
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setLinkStatus("copied");
    } catch {
      setLinkStatus("copy-failed");
    }
  }

  if (query.isPending || query.isFetching) return (
    <div className="space-y-3" role="status" aria-label="正在检查公开链接">
      <Skeleton className="h-6 w-32" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-8 w-36" />
    </div>
  );
  const error = mutation.error ?? query.error;
  const status = error instanceof DenApiError ? error.status : null;
  if (status === 403 || status === 404) return (
    <div className="flex items-center gap-2 text-muted-foreground" role="status">
      <Lock className="size-4 shrink-0" />
      <p>公开共享不可用。如需链接，请联系管理此产物的人员。</p>
    </div>
  );
  if (error || !query.data) return (
    <div className="space-y-3">
      <p role="alert" className="text-destructive">{status === 409
        ? "此产物已变更，请先检查公开链接再重试。"
        : mutation.isError
          ? "无法确认更改，请先检查公开链接再重试。"
          : "无法检查公开链接，请重试。"}</p>
      <Button variant="outline" size="sm" onClick={() => {
        mutation.reset();
        void query.refetch();
      }}>检查公开链接</Button>
    </div>
  );

  const { publicUrl, revisionId, canPublish, blockedBy } = query.data;
  const saving = mutation.isPending;
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="font-medium" role="status">{publicUrl ? "公开链接已开启" : "公开链接已关闭"}</p>
        <p className="text-muted-foreground">任何拥有此链接的人都可以查看已发布版本的内容。该视图不会使用已连接的工具或获取实时数据。</p>
      </div>
      {publicUrl ? (
        <>
          <p className="select-all break-all rounded-md border px-3 py-2 text-xs text-muted-foreground">{publicUrl}</p>
          <p className="text-xs text-muted-foreground">此链接既可在浏览器中打开，也可作为 MCP 端点使用。</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={saving} onClick={() => void copyLink(publicUrl)}>
              <Copy className="size-4" />复制链接
            </Button>
            <Button variant="outline" size="sm" disabled={saving} onClick={() => {
              setLinkStatus(null);
              void openDesktopUrl(publicUrl).catch(() => setLinkStatus("open-failed"));
            }}><ExternalLink className="size-4" />在浏览器中打开</Button>
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => void changeSharing(false, revisionId)}>
              {saving ? "正在关闭…" : "关闭公开链接"}
            </Button>
          </div>
          {linkStatus === "copied" ? <p role="status" className="text-muted-foreground">已复制链接。</p> : null}
          {linkStatus === "copy-failed" ? <p role="alert" className="text-destructive">无法复制链接，请选中并复制上方的 URL。</p> : null}
          {linkStatus === "open-failed" ? <p role="alert" className="text-destructive">无法打开浏览器，请复制链接后在浏览器中打开。</p> : null}
        </>
      ) : (
        <>
          {!canPublish ? <p className="flex items-center gap-2 text-muted-foreground"><Lock className="size-4 shrink-0" />{blockedBy === "storage" ? "此产物会保存数据，因此无法开启公开链接。" : "此产物使用了已连接的工具，请让编辑者在发布前移除相关工具。"}</p> : null}
          <Button size="sm" disabled={saving || !canPublish} onClick={() => void changeSharing(true, revisionId)}>
            {saving ? "正在发布…" : "发布公开链接"}
          </Button>
        </>
      )}
    </div>
  );
}
