/** @jsxImportSource react */
import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";

import {
  buildDenAuthUrl,
  readDenBootstrapConfig,
  setDenBootstrapConfig,
  type DenBootstrapConfig,
} from "@/app/lib/den";
import { exchangeHandoffAndSignIn } from "@/app/lib/den-handoff";
import { denSessionUpdatedEvent, denSettingsChangedEvent } from "@/app/lib/den-session-events";
import { markDesktopSignInInitiated } from "@/app/lib/den-sign-in-intent";
import { isActivationDeclinedError } from "@/app/lib/den-handoff";
import { enterpriseActivationRequired, resolvePrefilledEnterpriseServer } from "@/app/lib/enterprise-activation";
import { readDesktopDistributionInfo } from "@/app/lib/desktop";
import { parseManualAuthInput } from "@/app/lib/manual-auth-input";
import { normalizeOrganizationServerInput } from "@/app/lib/organization-server-input";
import { PageTitlebarRegion } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";
import { resolveExtensionIconSrc } from "@/react-app/design-system/extension-icon-src";
import { openBrowserAuthUrl } from "./open-browser-auth";

function subscribeToBootstrap(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(denSettingsChangedEvent, onStoreChange);
  return () => window.removeEventListener(denSettingsChangedEvent, onStoreChange);
}

const linkingCancelledMessage = "已取消关联。";

function activationErrorMessage(error: unknown, fallback: string): string {
  if (isActivationDeclinedError(error)) {
    return linkingCancelledMessage;
  }
  return error instanceof Error ? error.message : fallback;
}

type SessionErrorSnapshot = {
  seq: number;
  message: string | null;
};

let latestSessionError: SessionErrorSnapshot = { seq: 0, message: null };
const sessionErrorListeners = new Set<() => void>();
let sessionErrorSubscribed = false;

function handleSessionErrorEvent(event: WindowEventMap[typeof denSessionUpdatedEvent]) {
  const detail = event.detail;
  if (detail?.status !== "error") return;
  latestSessionError = {
    seq: latestSessionError.seq + 1,
    message: detail.message || "无法完成 OpenWork Enterprise 登录。",
  };
  for (const listener of sessionErrorListeners) listener();
}

function subscribeToSessionErrors(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => {};
  sessionErrorListeners.add(onStoreChange);
  if (!sessionErrorSubscribed) {
    window.addEventListener(denSessionUpdatedEvent, handleSessionErrorEvent);
    sessionErrorSubscribed = true;
  }
  return () => {
    sessionErrorListeners.delete(onStoreChange);
    if (sessionErrorListeners.size === 0 && sessionErrorSubscribed) {
      window.removeEventListener(denSessionUpdatedEvent, handleSessionErrorEvent);
      sessionErrorSubscribed = false;
    }
  };
}

function readSessionErrorSnapshot() {
  return latestSessionError;
}

type PendingServerConfirmation =
  | { kind: "browser"; baseUrl: string }
  | { kind: "manual"; baseUrl: string; grant: string; pasted: string };

function useActivationBootstrap() {
  return useSyncExternalStore(subscribeToBootstrap, readDenBootstrapConfig, readDenBootstrapConfig);
}

export function useEnterpriseActivationRequired() {
  return enterpriseActivationRequired(readDesktopDistributionInfo(), useActivationBootstrap());
}

function EnterpriseActivationPage({ bootstrap }: { bootstrap: DenBootstrapConfig }) {
  const seededServer = resolvePrefilledEnterpriseServer(bootstrap);
  const [userInteracted, setUserInteracted] = useState(false);
  const [serverInput, setServerInput] = useState<string | null>(seededServer ?? "");
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingServerConfirmation | null>(
    seededServer ? { kind: "browser", baseUrl: seededServer } : null,
  );
  const [serverError, setServerError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [browserBusy, setBrowserBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [acknowledgedErrorSeq, setAcknowledgedErrorSeq] = useState(() => readSessionErrorSnapshot().seq);
  const [browserHandoff, setBrowserHandoff] = useState<{ baseUrl: string; url: string } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  const sessionError = useSyncExternalStore(
    subscribeToSessionErrors,
    readSessionErrorSnapshot,
    readSessionErrorSnapshot,
  );
  const externalAuthError = sessionError.seq > acknowledgedErrorSeq ? sessionError.message : null;
  const activeAuthError = authError ?? externalAuthError;
  const linkingCancelled = activeAuthError === linkingCancelledMessage || activeAuthError === "Linking was cancelled.";
  const activeServerInput = userInteracted
    ? (serverInput ?? (linkingCancelled ? browserHandoff?.baseUrl : null) ?? "")
    : (seededServer ?? "");
  const activePendingConfirmation: PendingServerConfirmation | null = userInteracted
    ? pendingConfirmation
    : (seededServer ? { kind: "browser", baseUrl: seededServer } : null);

  const submitServer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setUserInteracted(true);
    setAcknowledgedErrorSeq(sessionError.seq);

    const pastedLink = parseManualAuthInput(activeServerInput);
    if (pastedLink?.baseUrl && pastedLink.grant) {
      const linkBaseUrl = normalizeOrganizationServerInput(pastedLink.baseUrl);
      if (linkBaseUrl) {
        setServerInput(activeServerInput);
        setPendingConfirmation({ kind: "manual", baseUrl: linkBaseUrl, grant: pastedLink.grant, pasted: activeServerInput });
        setServerError(null);
        setAuthError(null);
        setStatusMessage(`请在继续前确认 ${linkBaseUrl}。`);
        return;
      }
    }

    const baseUrl = normalizeOrganizationServerInput(activeServerInput);
    if (!baseUrl) {
      setServerInput(activeServerInput);
      setServerError("请输入有效的 OpenWork 服务器地址。");
      return;
    }

    setServerInput(baseUrl);
    setPendingConfirmation({ kind: "browser", baseUrl });
    setServerError(null);
    setAuthError(null);
    setStatusMessage(`请在继续前确认 ${baseUrl}。`);
  };

  const exchangeConfirmedGrant = async (grant: string, baseUrl: string) => {
    setAuthBusy(true);
    setAuthError(null);
    setServerError(null);
    setStatusMessage("正在完成 OpenWork Enterprise 登录…");
    try {
      const result = await exchangeHandoffAndSignIn(grant, {
        baseUrl,
        desktopInitiated: true,
        fallbackErrorMessage: "OpenWork Enterprise 未返回会话 Token。",
        bootstrap: {
          requireSignin: true,
          enterpriseActivation: {
            activatedAt: new Date().toISOString(),
            denBaseUrl: baseUrl,
          },
        },
      });
      if (!result.ok) {
        setStatusMessage(null);
        if (result.activationErrorCode === "activation_declined" || result.error === linkingCancelledMessage || result.error === "Linking was cancelled.") {
          setServerInput(baseUrl);
          setAuthError(linkingCancelledMessage);
        } else {
          setAuthError(result.error);
        }
        return;
      }
      if (enterpriseActivationRequired(readDesktopDistributionInfo(), readDenBootstrapConfig())) {
        setStatusMessage(null);
        setAuthError("无法为此组织激活 OpenWork Enterprise。");
      }
    } catch (error) {
      setStatusMessage(null);
      const message = activationErrorMessage(error, "无法完成 OpenWork Enterprise 登录。");
      if (message === linkingCancelledMessage) setServerInput(baseUrl);
      setAuthError(message);
    } finally {
      setAuthBusy(false);
    }
  };

  const confirmServer = async () => {
    const pending = activePendingConfirmation;
    if (!pending || browserBusy || authBusy) return;

    setUserInteracted(true);
    setAcknowledgedErrorSeq(sessionError.seq);
    setPendingConfirmation(null);
    if (pending.kind === "manual") {
      setServerInput(pending.pasted);
      await exchangeConfirmedGrant(pending.grant, pending.baseUrl);
      return;
    }
    setServerInput(pending.baseUrl);

    setBrowserBusy(true);
    setServerError(null);
    setAuthError(null);
    try {
      await setDenBootstrapConfig({
        baseUrl: pending.baseUrl,
        requireSignin: true,
        ...(typeof bootstrap.requireActivation === "boolean"
          ? { requireActivation: bootstrap.requireActivation }
          : {}),
      });
      markDesktopSignInInitiated();
      const signInUrl = buildDenAuthUrl(pending.baseUrl, "sign-in");
      const status = await openBrowserAuthUrl(signInUrl);
      setBrowserHandoff({ baseUrl: pending.baseUrl, url: signInUrl });
      setLinkCopied(false);
      setServerInput(null);
      if (status === "failed") {
        setStatusMessage(null);
        setAuthError("无法打开浏览器。请复制下方的登录链接并在浏览器中打开完成登录，然后将页面上的登录码粘贴到此处。");
        return;
      }
      setStatusMessage(status === "opening"
        ? "浏览器打开耗时较长。页面出现后请完成登录。如果之后未能自动回到 OpenWork，请从该页面复制登录码并粘贴到此处。"
        : "请在浏览器中完成登录。如果之后未能自动回到 OpenWork，请从该页面复制登录码并粘贴到此处。");
    } catch (error) {
      setStatusMessage(null);
      const message = activationErrorMessage(error, "无法保存此 OpenWork 服务器。");
      if (message === linkingCancelledMessage) {
        setAuthError(message);
      } else {
        setServerError(message);
      }
    } finally {
      setBrowserBusy(false);
    }
  };

  const liveMessage = serverError ?? (linkingCancelled
    ? t("connect.linking_cancelled")
    : activeAuthError ?? (activePendingConfirmation ? null : statusMessage));

  return (
    <div
      className="relative min-h-dvh bg-background text-foreground"
      data-state="enterprise-activation"
      data-testid="enterprise-activation-root"
    >
      <PageTitlebarRegion />

      <div
        className="relative z-10 flex min-h-dvh items-center justify-center px-6 py-16"
        data-testid="enterprise-activation-foreground"
      >
        <section
          className="w-full max-w-[720px] rounded-3xl border border-border bg-background px-8 pb-12 pt-10 sm:px-16 sm:pb-16 sm:pt-14"
          data-testid="enterprise-activation-card"
        >
          <div className="flex items-center gap-2.5">
            <img
              src={resolveExtensionIconSrc("/openwork-mark.svg")}
              alt=""
              width={26}
              height={26}
              className="max-h-[26px] shrink-0 object-contain object-left dark:invert"
              aria-hidden="true"
            />
            <span className="text-[15px] font-semibold tracking-tight text-foreground">
              OpenWork Enterprise
            </span>
          </div>

          <div className="mt-10 flex flex-col gap-2.5 sm:mt-14">
            <h1 className="text-[30px] font-semibold leading-[38px] tracking-[-0.03em] text-foreground sm:text-[38px] sm:leading-[46px]">
              将此应用关联到你的组织
            </h1>
            <p className="text-[15px] leading-[23px] text-muted-foreground">
              输入你的工作区地址（即你下载此应用的页面）。登录将在浏览器中完成后返回此处。
            </p>
          </div>

          <div className="mt-11 flex flex-col gap-4">
            {activePendingConfirmation ? null : (
              <form className="space-y-2" onSubmit={submitServer}>
                <label
                  className="text-sm font-medium text-foreground"
                  htmlFor="organization-server-input"
                >
                  {browserHandoff ? "登录码或工作区地址" : "工作区地址"}
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="organization-server-input"
                    data-testid="organization-server-input"
                    value={activeServerInput}
                    onChange={(event) => {
                      setUserInteracted(true);
                      setServerInput(event.currentTarget.value);
                    }}
                    placeholder={browserHandoff ? "粘贴来自浏览器的登录码" : "openwork.acme.com"}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={browserBusy || authBusy}
                    aria-invalid={serverError ? true : undefined}
                  />
                  <Button
                    type="submit"
                    className="sm:min-w-40"
                    disabled={browserBusy || authBusy}
                    data-testid="organization-server-continue"
                  >
                    继续
                  </Button>
                </div>
                {browserHandoff ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs leading-5 text-muted-foreground">
                    <span>浏览器没有打开？</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="organization-copy-sign-in-link"
                      onClick={() => {
                        void navigator.clipboard?.writeText(browserHandoff.url).then(
                          () => setLinkCopied(true),
                          () => setLinkCopied(false),
                        );
                      }}
                    >
                      {linkCopied ? "链接已复制" : "复制登录链接"}
                    </Button>
                  </div>
                ) : null}
              </form>
            )}

            {activePendingConfirmation ? (
              <section className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
                <p className="text-sm leading-6 text-foreground">
                  是否将此应用连接到 <strong className="break-all font-semibold">{activePendingConfirmation.baseUrl}</strong>？这将使用该组织登录并将 OpenWork Enterprise 与其绑定。
                </p>
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setUserInteracted(true);
                      setAcknowledgedErrorSeq(sessionError.seq);
                      setServerInput(
                        activePendingConfirmation.kind === "manual"
                          ? activePendingConfirmation.pasted
                          : activePendingConfirmation.baseUrl,
                      );
                      setPendingConfirmation(null);
                      setStatusMessage(null);
                    }}
                    disabled={browserBusy || authBusy}
                  >
                    返回
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void confirmServer()}
                    disabled={browserBusy || authBusy}
                    data-testid="organization-server-confirm"
                  >
                    {activePendingConfirmation.kind === "browser"
                      ? "在浏览器中继续"
                      : "确认并完成登录"}
                  </Button>
                </div>
              </section>
            ) : null}

            <div className="min-h-5 text-xs leading-5" aria-live="polite" role="status">
              {liveMessage ? (
                <span className={serverError || (activeAuthError && !linkingCancelled) ? "text-destructive" : "text-muted-foreground"}>
                  {liveMessage}
                </span>
              ) : null}
            </div>

          </div>
        </section>
      </div>
    </div>
  );
}

export function EnterpriseActivationGate({ children }: { children: ReactNode }) {
  const bootstrap = useActivationBootstrap();
  return enterpriseActivationRequired(readDesktopDistributionInfo(), bootstrap)
    ? <EnterpriseActivationPage bootstrap={bootstrap} />
    : children;
}
