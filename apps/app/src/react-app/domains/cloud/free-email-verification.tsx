import { useState } from "react";
import { createDenClient, readDenSettings } from "@/app/lib/den";
import { autoAccessRefreshEvent } from "@/app/lib/inference-access";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function FreeEmailVerification({ email }: { email: string }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [verified, setVerified] = useState(false);

  async function submit(send: boolean) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    const settings = readDenSettings();
    const client = createDenClient({ ...settings, token: settings.authToken });
    try {
      if (send) {
        await client.sendAccountVerificationCode(email);
        setSent(true);
        setCode("");
        setMessage(`验证码已发送至 ${email}。`);
      } else {
        await client.verifyAccountEmail(email, code.trim());
        setVerified(true);
        window.dispatchEvent(new Event(autoAccessRefreshEvent));
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "验证失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  if (verified) return <span role="status">邮箱已验证，你可以重新发送请求。</span>;
  return <div className="flex flex-wrap items-center gap-2">
    {sent && <Input aria-label="6 位邮箱验证码" autoComplete="one-time-code" inputMode="numeric"
      maxLength={6} value={code} onChange={event => setCode(event.target.value)} className="w-28" />}
    {sent && <Button type="button" size="xs" disabled={busy || !/^\d{6}$/.test(code)} onClick={() => void submit(false)}>验证</Button>}
    <Button type="button" size="xs" variant="outline" disabled={busy} onClick={() => void submit(true)}>
      {sent ? "重新发送验证码" : "发送邮箱验证码"}
    </Button>
    <span role="status" className="text-xs">{message}</span>
  </div>;
}
