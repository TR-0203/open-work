import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, ExternalLink } from "lucide-react";
import { DenApiError, type DenClient } from "@/app/lib/den";
import { openDesktopUrl } from "@/app/lib/desktop";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

type BuiltAppShareLinkTarget = { client: DenClient; orgId: string; appId: string };

export function BuiltAppShareLink({ client, orgId, appId }: BuiltAppShareLinkTarget & { scope?: readonly unknown[] }) {
  return <OrganizationLink client={client} orgId={orgId} appId={appId} />;
}

function OrganizationLink({ client, orgId, appId }: BuiltAppShareLinkTarget) {
  const dialogInstanceId = useId();
  const query = useQuery({
    queryKey: ["built-app-share-link", orgId, appId, dialogInstanceId],
    queryFn: () => client.getBuiltMcpAppShareLink(orgId, appId),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [linkStatus, setLinkStatus] = useState<"copied" | "copy-failed" | "open-failed" | null>(null);

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      setLinkStatus("copy-failed");
      return;
    }
    setLinkStatus("copied");
  }

  if (query.isPending || query.isFetching) return (
    <div className="space-y-3" role="status" aria-label="正在检查组织链接">
      <Skeleton className="h-6 w-32" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-8 w-36" />
    </div>
  );
  const error = query.error;
  if (error instanceof DenApiError && error.status === 404 &&
    (error.code === "mcp_app_not_found" || error.code === "feature_disabled")) return null;
  if (error || !query.data) return (
    <div className="space-y-3">
      <p role="alert" className="text-destructive">无法检查组织链接，请重试。</p>
      <Button variant="outline" size="sm" onClick={() => void query.refetch()}>重试</Button>
    </div>
  );

  const { url } = query.data;
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="font-medium">组织内部链接</h3>
        <p className="text-muted-foreground">收到此链接的成员登录 OpenWork 后即可在浏览器中打开，并查看其本人已连接工具的实时数据。</p>
      </div>
      <p className="select-all break-all rounded-md border px-3 py-2 text-xs text-muted-foreground">{url}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => void copyLink(url)}><Copy className="size-4" />复制链接</Button>
        <Button variant="outline" size="sm" onClick={() => {
          setLinkStatus(null);
          void openDesktopUrl(url).catch(() => setLinkStatus("open-failed"));
        }}><ExternalLink className="size-4" />在浏览器中打开</Button>
      </div>
      {linkStatus === "copied" ? <p role="status" className="text-muted-foreground">已复制链接。</p> : null}
      {linkStatus === "copy-failed" ? <p role="alert" className="text-destructive">无法复制链接，请选中并复制上方的 URL。</p> : null}
      {linkStatus === "open-failed" ? <p role="alert" className="text-destructive">无法打开浏览器，请复制链接后在浏览器中打开。</p> : null}
    </div>
  );
}
