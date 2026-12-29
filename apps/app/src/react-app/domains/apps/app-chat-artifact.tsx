import { Blocks } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMessageList } from "@/components/chat/message-list-provider";
import { useUiStateStore } from "@/react-app/shell/ui-state-store";
import { usePanelSessionFor } from "@/react-app/kernel/panel-session-context";
import { usePanelTabStore } from "../session/panel/panel-tab-store";
import { type AppReference } from "./app-artifact";

export function AppChatArtifact({ appId, revisionId, receiptId, title }: AppReference & { title: string }) {
  const { sessionId } = useMessageList();
  const panelSessionId = usePanelSessionFor(sessionId);
  const open = () => {
    usePanelTabStore.getState().openTab(panelSessionId, {
      type: "app", id: `app:${appId}:${revisionId}:${receiptId ?? "latest"}`, label: title, appId, revisionId, receiptId,
    });
    useUiStateStore.getState().setSidePanelState(panelSessionId, "panel");
  };
  return <div className="mt-3 overflow-hidden rounded-xl border">
    <div className="flex items-center justify-between gap-3 border-b px-3 py-2"><span className="flex items-center gap-2 text-sm"><Blocks className="size-4" />{title}</span><Button size="sm" variant="ghost" onClick={open}>打开预览</Button></div>
    <p className="px-3 py-3 text-sm text-muted-foreground">可在预览中试用此产物，在此对话中提出修改意见，然后点击“保存”即可再次使用。</p>
  </div>;
}
