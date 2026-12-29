/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowRight, FileText, Folder, KeyRound, Layers, NotebookPen, Plug, Table2, X, Zap, type LucideIcon } from "lucide-react";
import { HIDE_OPENWORK_CLOUD, useAihubMeta } from "@/react-app/domains/settings/aihub-config";

import { DEFAULT_MODEL } from "@/app/constants";
import { getDisplaySessionTitle } from "@/app/lib/session-title";
import { cn } from "@/lib/utils";
import { formatSessionRelativeTime, type SessionListItem } from "../sidebar/utils";
import { sessionActivityAt } from "../sidebar/session-activity";
import type { projectHistory } from "../sidebar/chat-projects";
import { t } from "@/i18n";
import { useIsMobile } from "@/hooks/use-mobile";
import { DescriptiveButton, DescriptiveButtonTitle } from "@/components/descriptive-button";
import { Button } from "@/components/ui/button";
import type { ComposerAttachment } from "@/app/types";
import { resolveOrganizationPromptCardContent } from "@/components/chat/task-suggestions";
import { useCheckDesktopRestriction, useOrgRestrictions } from "@/react-app/domains/cloud/desktop-config-provider";
import { useDenAuth } from "@/react-app/domains/cloud/den-auth-provider";
import {
  getOpenWorkModelsActionUrl,
  hideOpenWorkModelsPromo,
  isOpenWorkModelsPromoHidden,
  openWorkModelsPromoChangedEvent,
  useOpenWorkModelsPromoEligibility,
} from "@/react-app/domains/cloud/openwork-models-promo";
import { usePlatform } from "@/react-app/kernel/platform";
import { SignInHandoffNotice } from "@/react-app/domains/cloud/sign-in-handoff-notice";
import { RemoteAccessAsk } from "@/react-app/domains/devices/remote-access-ask";
import { useCloudSignIn } from "@/react-app/domains/cloud/sign-in-return";
import { persistableComposerDraftText, useComposerStateStore } from "@/react-app/domains/session/surface/composer-state-store";
import { useNewTaskDraftState } from "@/react-app/domains/session/sync/draft-store";
import {
  NewTaskComposer,
  type NewTaskComposerContext,
  type NewTaskComposerHandoff,
} from "./new-task-composer";
import { consumePendingChatSeed, pendingChatSeedEvent } from "./pending-chat-seed";
import { hideEmptyHeroIntroduction } from "./empty-hero-introduction";
import { hasOrganizationStarterPrompts } from "./connected-app-starters";
import { onboardingConnectorLogo } from "@/react-app/design-system/connector-logos";
import { startFirstTask } from "@/app/lib/analytics";

type HeroSuggestion = {
  title: string;
  description: string;
  prompt: string;
  open?: () => void;
  requiresEmptyDraft?: boolean;
  icon?: LucideIcon;
  logo?: string;
  sample?: boolean;
};

const DEFAULT_SUGGESTIONS: HeroSuggestion[] = [
  {
    title: "总结本周工作",
    description: "从邮件和日历中提取重点内容。",
    prompt: "总结我本周的工作：从已连接的邮件和日历中提取重点，给我一份简短的摘要，说明发生了什么以及哪些事项需要我关注。",
  },
  {
    title: "整理电子表格",
    description: "拖入 CSV 并描述你想要的结果。",
    sample: true,
    prompt: "创建一个包含 20 行模拟客户数据（姓名、邮箱、公司、营收）的示例 CSV 文件，然后向我展示数据摘要。",
  },
  {
    title: "起草文档",
    description: "根据几条要点生成报告、邮件或简报。",
    prompt: "起草一份单页项目简报。先询问我需要哪些要点，然后将其整理成结构清晰、条理分明的文档。",
  },
  {
    title: "自动化网页任务",
    description: "使用内置浏览器完成重复操作。",
    prompt: "在浏览器中打开 craigslist.org 并搜索待售沙发，向我展示前 5 个带有价格的结果。",
  },
];

export type SessionEmptyHeroProps = {
  project?: {
    name: string;
    folder?: string;
    chats: ReturnType<typeof projectHistory>;
    open: (id: string) => void;
  };
  providerCount: number;
  busy?: boolean;
  onRunTask: (
    prompt: string,
    attachments: ComposerAttachment[],
    handoff?: NewTaskComposerHandoff,
  ) => void | Promise<void>;
  onOpenProviderAuth?: () => void;
  onLibraryStart?: (kind: "connection" | "skill") => void;
  connectedAppSuggestions?: Array<Pick<HeroSuggestion, "title" | "description" | "prompt">>;
  composer?: NewTaskComposerContext | null;
  onOpenCloudChat?: NonNullable<NewTaskComposerContext["onOpenCloudChat"]>;
};

function ProjectChatList({ project }: { project: NonNullable<SessionEmptyHeroProps["project"]> }) {
  const row = (chat: SessionListItem, side = false) => {
    const title = getDisplaySessionTitle(chat.title);
    return (
      <Button variant="ghost" className={cn("w-full justify-start gap-3 rounded-md px-1 font-normal", side ? "h-9 text-[13px] text-muted-foreground" : "h-11 text-sm")}
        onClick={() => project.open(chat.id)}>
        {side && <span className="sr-only">{t("session_tree.side_chat")}: </span>}
        <span className="min-w-0 truncate" title={title}>{title}</span>
        <span className="ms-auto shrink-0 text-xs tabular-nums text-muted-foreground">{formatSessionRelativeTime(sessionActivityAt(chat))}</span>
      </Button>
    );
  };
  return (
    <section data-project-history className="min-w-0 max-lg:shrink-0">
      <h3 className="mb-2 text-xs font-medium text-muted-foreground">{t("projects.chats")}</h3>
      {project.chats.length ? <ul>
        {project.chats.map(({ chat, children }) => (
          <li key={chat.id} className="border-t border-border/60 py-0.5">
            {row(chat)}
            {children.length > 0 && <ul className="ms-3 mb-2 border-s border-border ps-3">
              {children.map(child => <li key={child.id}>{row(child, true)}</li>)}
            </ul>}
          </li>
        ))}
      </ul> : <p className="text-sm text-muted-foreground">{t("projects.empty")}</p>}
    </section>
  );
}

export function SessionEmptyHero(props: SessionEmptyHeroProps) {
  const persistedDraft = useNewTaskDraftState(props.composer?.draftScope, props.composer?.workspaceId, props.composer?.draftSessionId);
  const [prompt, setPromptState] = useState(() => (
    props.composer?.draftOwnerKey ? useComposerStateStore.getState().sessions[props.composer.draftOwnerKey]?.draft : undefined
  ) ?? persistedDraft.snapshot?.text ?? "");
  const promptRef = useRef(prompt);
  const restoreFocus = useRef(!props.composer?.workspaceId && Boolean(prompt));
  const sendInFlightRef = useRef(false);
  const [sendInFlight, setSendInFlight] = useState(false);
  const [composing, setComposing] = useState(false);
  const composerDockRef = useRef<HTMLDivElement>(null);
  const openCloudChat = props.onOpenCloudChat;
  const isMobile = useIsMobile();
  const hideIntroduction = hideEmptyHeroIntroduction(isMobile, composing, prompt, sendInFlight || Boolean(props.busy));

  useEffect(() => {
    const frame = restoreFocus.current ? requestAnimationFrame(() => {
      const editor = composerDockRef.current?.querySelector<HTMLElement>('[data-composer-editor][contenteditable="true"]');
      if (!editor || (document.activeElement !== document.body && document.activeElement !== editor)) return;
      editor.focus({ preventScroll: true });
      document.getSelection()?.collapse(editor, editor.childNodes.length);
    }) : undefined;
    const leaveComposer = (event: Event) => {
      if (event.target instanceof Node && !composerDockRef.current?.contains(event.target)) {
        setComposing(false);
      }
    };
    document.addEventListener("pointerdown", leaveComposer);
    document.addEventListener("focusin", leaveComposer);
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", leaveComposer);
      document.removeEventListener("focusin", leaveComposer);
    };
  }, []);
  const persistPrompt = persistedDraft.save;
  const setPrompt = useCallback((value: string) => {
    setPromptState(value);
    promptRef.current = value;
    if (sendInFlightRef.current) return;
    persistPrompt({ text: persistableComposerDraftText(value), mode: "prompt" });
  }, [persistPrompt]);
  const orgRestrictions = useOrgRestrictions();
  const checkDesktopRestriction = useCheckDesktopRestriction();
  const canAddProviders = !checkDesktopRestriction({ restriction: "allowCustomProviders" });
  const platform = usePlatform();
  const denAuth = useDenAuth();
  const signIn = useCloudSignIn();
  const openWorkModelsPromoEligible = useOpenWorkModelsPromoEligibility();
  const [modelsPromoHidden, setModelsPromoHidden] = useState(isOpenWorkModelsPromoHidden);

  useEffect(() => {
    const handlePromoChanged = () => setModelsPromoHidden(isOpenWorkModelsPromoHidden());
    window.addEventListener(openWorkModelsPromoChangedEvent, handlePromoChanged);
    return () => window.removeEventListener(openWorkModelsPromoChangedEvent, handlePromoChanged);
  }, []);

  useEffect(() => {
    const seed = () => {
      if (!props.composer) return;
      const pending = consumePendingChatSeed(props.composer.destination?.parent ? props.composer.draftOwnerKey : undefined);
      if (!pending) return;
      if (pending.agent) props.composer.onSelectAgent(pending.agent);
      if (pending.draft) setPrompt(pending.draft);
      if (!props.composer.destination?.parent) window.dispatchEvent(new Event("openwork:focusPrompt"));
    };
    seed();
    window.addEventListener(pendingChatSeedEvent, seed);
    return () => window.removeEventListener(pendingChatSeedEvent, seed);
  }, [props.composer, setPrompt]);

  const onFreeStarterModel = props.composer?.selectedModel.providerID === DEFAULT_MODEL.providerID;
  const showModelsHint =
    openWorkModelsPromoEligible &&
    !modelsPromoHidden &&
    !props.composer?.openWorkModelsEntitled &&
    onFreeStarterModel;

  const organizationPrompts = orgRestrictions.onboardingPrompts;
  const useOrganizationStarters = organizationPrompts !== undefined && (!props.onLibraryStart || hasOrganizationStarterPrompts(organizationPrompts));
  const suggestions: HeroSuggestion[] = useOrganizationStarters
    ? organizationPrompts.map((orgPrompt, index) => {
      const card = resolveOrganizationPromptCardContent({
        prompt: orgPrompt,
        description: orgRestrictions.onboardingPromptDescriptions?.[index],
        index,
      });
      return { title: card.title, description: card.description, prompt: card.selectionPrompt };
    })
    : props.onLibraryStart ? [
      ...(props.connectedAppSuggestions ?? []).map(suggestion => ({ ...suggestion, logo: onboardingConnectorLogo(suggestion.title), icon: Plug, requiresEmptyDraft: true })),
      { title: "连接应用", icon: Plug, description: "从你的库中选择一个连接器。", prompt: "", open: () => props.onLibraryStart?.("connection") },
      { title: "创建技能", icon: NotebookPen, description: "在你的库中保存可复用的指令。", prompt: "", open: () => props.onLibraryStart?.("skill") },
      { ...DEFAULT_SUGGESTIONS[1], icon: Table2 },
      { ...DEFAULT_SUGGESTIONS[2], icon: FileText },
    ].slice(0, 4) : DEFAULT_SUGGESTIONS;

  const submit = async (
    resolvedPrompt: string,
    attachments: ComposerAttachment[],
    handoff?: NewTaskComposerHandoff,
  ) => {
    const trimmedPrompt = resolvedPrompt.trim();
    if ((!trimmedPrompt && !attachments.length) || props.busy) return;
    sendInFlightRef.current = true;
    setSendInFlight(true);
    try {
      const work = props.onRunTask(trimmedPrompt, attachments, handoff);
      persistedDraft.clear();
      await work;
    } catch (error) {
      sendInFlightRef.current = false;
      setSendInFlight(false);
      persistPrompt({ text: persistableComposerDraftText(promptRef.current), mode: "prompt" });
      throw error;
    }
  };

  const fillPrompt = (value: string) => {
    setPrompt(value);
    window.dispatchEvent(new Event("openwork:focusPrompt"));
  };

  return (
    <div data-chat-empty-hero className={cn("mx-auto flex w-full min-w-0 flex-col px-4 max-lg:h-full max-lg:min-h-0 max-lg:gap-4 max-lg:overflow-y-auto max-lg:px-3 max-lg:pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-6", props.project ? "max-w-[684px] gap-8" : "max-w-[640px] gap-6")}>
      {props.project ? (
        <div data-empty-greeting hidden={hideIntroduction} className="shrink-0 max-lg:pt-6">
          <h2 className="flex min-w-0 items-center gap-3 text-xl font-medium tracking-tight text-foreground">
            {props.project.folder ? <Folder aria-hidden className="size-5 shrink-0 text-muted-foreground" /> : <Layers aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
            <span className="truncate" title={props.project.name}>{props.project.name}</span>
          </h2>
          <p className="mt-1 truncate ps-8 text-xs text-muted-foreground" title={props.project.folder}>
            {t(props.project.folder ? "projects.folder_connected" : "projects.chats_only")}
          </p>
        </div>
      ) : (
        <div data-empty-greeting hidden={hideIntroduction} className="text-center max-lg:pt-6">
          <h2 className="text-lg font-medium tracking-tight text-foreground">有什么可以帮你？</h2>
        </div>
      )}

      <div ref={composerDockRef} onFocusCapture={() => setComposing(true)} data-empty-composer-dock data-cloud-start-composer={openCloudChat ? "" : undefined} className="max-lg:sticky max-lg:bottom-0 max-lg:order-last max-lg:mt-auto max-lg:shrink-0 max-lg:bg-dls-surface">
      <RemoteAccessAsk />
      <SignInHandoffNotice workspaceId={props.composer?.workspaceId} sessionId={null} hasDraft={Boolean(persistableComposerDraftText(prompt).trim())} />
      <NewTaskComposer
        draft={prompt}
        onDraftChange={setPrompt}
        onRunTask={submit}
        busy={props.busy ?? false}
        firstTaskStarter={props.project || !suggestions.length ? "none" : useOrganizationStarters ? "organization" : props.onLibraryStart ? "library" : "default"}
        context={props.composer && openCloudChat ? {
          ...props.composer,
          onOpenCloudChat: (threadKey) => {
            if (composerDockRef.current?.isConnected) openCloudChat(threadKey);
          },
        } : props.composer ?? null}
      />
      </div>

      {!HIDE_OPENWORK_CLOUD && showModelsHint ? (
        <div
          className="flex items-center justify-center gap-2 text-[12px] text-muted-foreground"
          data-testid="openwork-models-hint"
        >
          <span>正在使用免费入门模型。</span>
          <button
            type="button"
            className="flex items-center gap-1 font-medium text-blue-10 transition-colors hover:text-blue-11"
            onClick={() => {
              const url = getOpenWorkModelsActionUrl(denAuth.isSignedIn, "sign-up");
              if (denAuth.isSignedIn) platform.openLink(url);
              else signIn({ url, workspaceId: props.composer?.workspaceId, fallback: () => platform.openLink(url) });
            }}
          >
            无需 API Key 即可获取前沿模型
            <ArrowRight className="size-3" />
          </button>
          <button
            type="button"
            className="flex size-5 items-center justify-center rounded text-muted-foreground/70 transition-colors hover:text-foreground"
            onClick={hideOpenWorkModelsPromo}
            aria-label="隐藏 OpenWork 模型提示"
          >
            <X className="size-3" />
          </button>
        </div>
      ) : null}

      {HIDE_OPENWORK_CLOUD ? (
        <AihubQuickConnectCard />
      ) : !showModelsHint && canAddProviders && props.providerCount === 0 && props.onOpenProviderAuth ? (
        <button
          type="button"
          className="flex w-full items-start gap-3 rounded-xl border border-blue-7/50 bg-blue-2/40 p-3.5 text-left transition-colors hover:bg-blue-3/50"
          onClick={props.onOpenProviderAuth}
        >
          <Zap className="mt-0.5 size-4 shrink-0 text-blue-10" />
          <div>
            <div className="text-[13px] font-medium text-foreground">连接模型提供商</div>
            <div className="mt-0.5 text-[12px] text-muted-foreground">
              添加 Anthropic、OpenAI、Google 或其他提供商的 API Key，以便运行任务。
            </div>
          </div>
        </button>
      ) : null}

      {props.project ? !hideIntroduction && <ProjectChatList project={props.project} /> : <div data-empty-suggestions hidden={hideIntroduction} className={hideIntroduction ? "hidden" : "grid gap-2 sm:grid-cols-2"}>
        {suggestions.map((suggestion) => (
          <DescriptiveButton
            key={suggestion.title}
            className="min-h-10 items-center rounded-xl bg-background px-3 py-2 text-foreground hover:border-foreground/20 hover:bg-muted/60 max-lg:min-h-11"
            aria-label={`${suggestion.title}：${suggestion.description}`}
            disabled={suggestion.requiresEmptyDraft && Boolean(prompt)}
            title={suggestion.requiresEmptyDraft && prompt ? "请先清空草稿再使用此模板。" : undefined}
            onClick={suggestion.open ?? (() => {
              if (!suggestion.requiresEmptyDraft || !promptRef.current) {
                if (suggestion.prompt) startFirstTask(suggestion.sample ? "sample" : "starter");
                fillPrompt(suggestion.prompt);
              }
            })}
          >
            {suggestion.logo ? <img src={suggestion.logo} alt="" className="size-4 shrink-0 object-contain" />
              : suggestion.icon && <suggestion.icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-hover/button:text-foreground" strokeWidth={1.5} />}
            <DescriptiveButtonTitle>{suggestion.title}</DescriptiveButtonTitle>
            {suggestion.icon && <ArrowRight aria-hidden="true" className="ml-auto size-4 shrink-0 text-muted-foreground/70 transition-transform duration-150 ease-out motion-safe:group-hover/button:translate-x-0.5 motion-reduce:transition-none" strokeWidth={1.5} />}
          </DescriptiveButton>
        ))}
      </div>}
    </div>
  );
}

function AihubQuickConnectCard() {
  const navigate = useNavigate();
  const aihubMeta = useAihubMeta();
  if (aihubMeta.configured) return null;
  return (
    <button
      type="button"
      className="flex w-full items-start gap-3 rounded-xl border border-blue-7/50 bg-blue-2/40 p-3.5 text-left transition-colors hover:bg-blue-3/50"
      onClick={() => navigate("/settings/aihub")}
    >
      <KeyRound className="mt-0.5 size-4 shrink-0 text-blue-10" />
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium text-foreground">配置公司 AIHub 密钥</div>
        <div className="mt-0.5 text-[12px] text-muted-foreground">
          已默认预置 gpuhub-api.glmszq.com，输入你的 Token 即可自动同步模型并开始对话。
        </div>
      </div>
      <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
