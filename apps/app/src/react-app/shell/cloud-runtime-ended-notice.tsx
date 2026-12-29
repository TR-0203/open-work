import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useCloudRuntimeEnded } from "@/react-app/kernel/hosted-web-runtime";

export function CloudRuntimeEndedNotice() {
  const ended = useCloudRuntimeEnded();
  if (!ended) return null;
  return (
    <AlertDialog open>
      <AlertDialogContent data-testid="cloud-runtime-ended">
        <AlertDialogHeader>
          <AlertDialogTitle>Cloud 会话已关闭</AlertDialogTitle>
          <AlertDialogDescription>
            你的组织已关闭 Cloud 会话。历史对话已保留，但无法从此页面发送新消息。请重新加载以在工作区中继续。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction onClick={() => window.location.assign("/")}>重新加载</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
