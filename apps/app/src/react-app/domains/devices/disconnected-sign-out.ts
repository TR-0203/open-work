import { readDenSettings } from "@/app/lib/den"
import { notifyAlert } from "@/react-app/shell/notifications"
import { thisComputerStillDisconnected, useComputerConnectionStore } from "./computer-connection-store"

let explainedSignIn: string | null = null

export function explainSignOutAfterDisconnect() {
  if (!thisComputerStillDisconnected()) return
  const signIn = useComputerConnectionStore.getState().disconnectedSignIn
  if (signIn === explainedSignIn) return
  explainedSignIn = signIn
  const organization = readDenSettings().activeOrgName?.trim() || "你的组织"
  notifyAlert({
    kind: "cloud",
    severity: "info",
    title: `此电脑已与 ${organization} 断开连接。请重新登录以重新连接。`,
    dedupeKey: "computer-disconnected-sign-out",
  })
}
