import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import type { OrganizationVerification } from "@/react-app/infra/organization-session"
import { DenReauthNotice } from "./den-reauth-notice"

export default function OrganizationVerificationDialog({ pending }: { pending: OrganizationVerification }) {
  return <Dialog open onOpenChange={open => { if (!open) pending.cancel() }}>
    <DialogContent>
      <DialogTitle>确认你的身份</DialogTitle>
      <DenReauthNotice
        organizationSettings
        ssoSlug={pending.ssoSlug}
        title={pending.ssoSlug ? "使用 SSO 登录" : "在浏览器中验证"}
        description={pending.ssoSlug ? "登录后请检查你的 SSO 设置并再次保存。" : "验证完成后，OpenWork 将自动重试一次此更改。"}
        onVerified={pending.verify}
        onCancel={pending.cancel}
      />
    </DialogContent>
  </Dialog>
}
