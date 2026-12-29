import { Pin, PinOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBuiltDashboardApps } from "../dashboard/built-dashboard-apps";

export function BuiltAppPinButton({ appId }: { appId: string }) {
  const built = useBuiltDashboardApps();
  const pinned = built.ids.includes(appId);
  const available = built.ready && built.apps.some(app => app.connectionId === appId);
  const reason = !built.identityVerified
    ? "请登录后再固定产物。"
    : built.query.isError
      ? "无法验证访问权限。请刷新产物列表后重试。"
      : !built.query.isSuccess
        ? "正在检查产物访问权限。"
        : !available
          ? "此产物在你的目录中不可用。"
          : undefined;
  const Icon = pinned ? PinOff : Pin;
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-pressed={pinned}
      disabled={!available}
      title={reason}
      onClick={() => {
        if (!available) return;
        built.setAdded(appId, !pinned);
      }}
    >
      <Icon className="size-4" />
      {pinned ? "取消固定" : "固定"}
    </Button>
  );
}
