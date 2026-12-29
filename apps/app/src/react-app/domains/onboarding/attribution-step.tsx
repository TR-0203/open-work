/** @jsxImportSource react */
import { useState, type Ref } from "react";

import {
  PageDescription,
  PageHeader,
  PageTitle,
  PageTitlebarRegion,
} from "@/components/page";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  BotIcon,
  GithubIcon,
  MessageCircleIcon,
  SearchIcon,
  SkipForwardIcon,
  UsersIcon,
} from "lucide-react";

export type AttributionSource =
  | "ai_assistant"
  | "search"
  | "social"
  | "github"
  | "friend_or_colleague";

type AttributionOption = {
  source: AttributionSource;
  label: string;
  description: string;
  icon: typeof BotIcon;
};

const options: AttributionOption[] = [
  {
    source: "ai_assistant",
    label: "AI 助手",
    description: "ChatGPT、Claude、Gemini、Perplexity...",
    icon: BotIcon,
  },
  {
    source: "search",
    label: "搜索引擎",
    description: "Google、Bing、DuckDuckGo...",
    icon: SearchIcon,
  },
  {
    source: "social",
    label: "社交媒体",
    description: "X、LinkedIn、YouTube、Reddit...",
    icon: MessageCircleIcon,
  },
  {
    source: "github",
    label: "GitHub 或开源社区",
    description: "代码仓库、Star 榜单、Awesome 列表...",
    icon: GithubIcon,
  },
  {
    source: "friend_or_colleague",
    label: "朋友或同事推荐",
    description: "由他人直接推荐。",
    icon: UsersIcon,
  },
];

type AttributionStepProps = {
  ref?: Ref<HTMLDivElement>;
  onSubmit: (source: AttributionSource, aiPrompt?: string) => void;
  onSkip: () => void;
};

export function AttributionStep({ ref, onSubmit, onSkip }: AttributionStepProps) {
  const [aiSelected, setAiSelected] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");

  return (
    <div ref={ref} className="fixed inset-0 z-50 flex items-center justify-center bg-background">
      <PageTitlebarRegion />

      <div className="relative z-10 mx-6 w-full max-w-md rounded-3xl border border-border bg-background px-8 py-10">
        <PageHeader className="mb-8 text-center">
          <PageTitle>你是如何了解到 OpenWork 的？</PageTitle>
          <PageDescription>
            一个小问题，有助于我们更好地了解大家从哪里找到我们。
          </PageDescription>
        </PageHeader>

        {aiSelected ? (
          <div className="space-y-3">
            <div className="text-sm font-medium text-foreground">
              你向 AI 提了什么问题？
            </div>
            <Textarea
              autoFocus
              value={aiPrompt}
              onChange={(event) => setAiPrompt(event.target.value)}
              placeholder={'例如：“Claude Cowork 最佳开源替代方案”'}
              rows={3}
            />
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onSubmit("ai_assistant")}
              >
                跳过此项
              </Button>
              <Button size="sm" onClick={() => onSubmit("ai_assistant", aiPrompt)}>
                继续
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {options.map((option) => (
              <button
                key={option.source}
                type="button"
                className="flex w-full items-start gap-4 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:bg-accent"
                onClick={() => {
                  if (option.source === "ai_assistant") {
                    setAiSelected(true);
                    return;
                  }
                  onSubmit(option.source);
                }}
              >
                <option.icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                <div>
                  <div className="text-sm font-medium text-foreground">
                    {option.label}
                  </div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {option.description}
                  </div>
                </div>
              </button>
            ))}

            <div className="pt-1 text-center">
              <Button variant="ghost" size="sm" onClick={onSkip}>
                <SkipForwardIcon className="mr-1.5 size-3.5" />
                跳过
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
