import { t } from "@/i18n";
import { isDesktopRuntime } from "@/app/lib/runtime-env";
import type { PlatformCapabilities } from "@/app/lib/platform-capabilities";
import type { DesktopAppRestrictionChecker } from "@/app/cloud/desktop-app-restrictions";
import type { SettingsTab } from "@/app/types";
import {
  getSettingsNavGroups,
  getSettingsTabDescription,
  getSettingsTabLabel,
} from "@/react-app/domains/settings/shell/settings-page";

import { ADVANCED_SETTINGS_SECTIONS } from "@/react-app/domains/settings/advanced-sections";

import type { PaletteItem } from "./command-palette-search";

const SETTINGS_KEYWORDS: Partial<Record<SettingsTab, string[]>> = {
  aihub: ["aihub", "token", "key", "api", "gpuhub", "公司", "密钥", "渠道", "模型"],
  ai: ["provider", "providers", "api key", "anthropic", "openai", "openrouter", "google", "gemini", "claude", "gpt", "connect model", "models"],
  preferences: ["default model", "reasoning", "thinking", "compaction", "effort"],
  permissions: ["authorized folders", "folder access", "file access", "allow", "permission denied", "sandbox", "approvals", "file sharing", "uploads", "always allow", "drive", "gmail", "outlook"],
  extensions: ["library", "skills", "plugins", "mcp", "connections", "tools", "apps"],
  environment: ["env", "environment variables", "secrets", "tokens", "api keys"],
  advanced: ["advanced settings", "runtime", "developer", "connection", "server", "port", "reset", "fix", "repair", "clean up", "troubleshoot", "recovery"],
  shortcuts: ["shortcut", "shortcuts", "keyboard", "keys", "hotkey", "keybinding", "switch model", "fast"],
  appearance: ["theme", "dark mode", "light mode", "color", "font", "look"],
  updates: ["version", "upgrade", "check for updates", "release"],
  debug: ["logs", "diagnostics", "developer mode"],
  usage: ["usage", "limit", "spend", "budget", "quota", "increase"],
  computer: ["computer use", "control apps", "mouse", "keyboard", "screen", "accessibility", "screen recording", "automate mac"],
  devices: ["devices", "remote", "cloud computers", "desktops", "other computers"],
  "cloud-account": ["sign in", "log in", "login", "account", "organization", "org", "den", "cloud", "openwork cloud"],
  general: ["settings", "preferences", "options", "configure"],
};

const LIBRARY_SECTIONS = [
  { slug: "skills", title: "技能", detail: "教智能体执行特定工作流的指令", keywords: ["skill", "instructions", "workflows", "技能", "工作流"] },
  { slug: "mcps", title: "MCP 服务器", detail: "通过 MCP 连接的工具和服务", keywords: ["mcp", "servers", "tools", "服务器", "工具"] },
  { slug: "connections", title: "连接", detail: "已连接的组织应用与服务", keywords: ["apps", "services", "sign in", "连接", "应用", "服务"] },
  { slug: "plugins", title: "插件", detail: "用于添加工具和行为的扩展", keywords: ["extensions", "tools", "hooks", "插件", "扩展"] },
  { slug: "agents", title: "智能体", detail: "对话中可用的专业智能体", keywords: ["agent", "assistants", "modes", "智能体", "助手"] },
  { slug: "commands", title: "命令", detail: "可在输入框中使用的斜杠命令", keywords: ["command", "slash", "prompts", "命令", "斜杠"] },
] satisfies Array<{ slug: string; title: string; detail: string; keywords: string[] }>;

export function buildCommandPaletteSettingsItems(input: {
  developerMode: boolean;
  capabilities: Pick<PlatformCapabilities, "autoUpdate">;
  checkRestriction?: DesktopAppRestrictionChecker;
  onOpenOrganization?: () => void;
  onOpenSettings: (route: string) => void;
  onOpenExtensions: (section?: string) => void;
}): PaletteItem[] {
  const checkRestriction = input.checkRestriction ?? (() => false);
  const nav = getSettingsNavGroups({ developerMode: input.developerMode, capabilities: input.capabilities, checkRestriction });
  const tabs: SettingsTab[] = [
    ...nav.hub,
    ...nav.workspace,
    ...nav.global,
    ...nav.cloud,
  ];

  const tabItems = tabs.map((tab): PaletteItem => ({
    id: `settings:${tab}`,
    title: tab === "advanced" ? "高级设置" : getSettingsTabLabel(tab),
    detail: getSettingsTabDescription(tab),
    keywords: SETTINGS_KEYWORDS[tab],
    breadcrumb: "设置",
    group: "settings",
    action: () => {
      if (tab === "extensions") {
        input.onOpenExtensions();
        return;
      }
      input.onOpenSettings(`/settings/${tab}`);
    },
  }));

  if (input.onOpenOrganization) tabItems.push({
    id: "organization-settings",
    title: t("status.organization_settings"),
    group: "settings",
    keywords: ["team", "members", "license", "billing", "organization"],
    action: input.onOpenOrganization,
  });

  const libraryItems = LIBRARY_SECTIONS.map((section): PaletteItem => ({
    id: `settings:extensions/${section.slug}`,
    title: section.title,
    detail: section.detail,
    keywords: section.keywords,
    breadcrumb: "设置 › 资源库",
    group: "settings",
    action: () => input.onOpenExtensions(section.slug),
  }));

  const advancedItems: PaletteItem[] = tabs.includes("advanced")
    ? ADVANCED_SETTINGS_SECTIONS.filter((section) => section.id !== "experimental-engine" || isDesktopRuntime()).map((section) => ({
        id: `settings:advanced/${section.id}`,
        title: section.title,
        keywords: section.keywords,
        breadcrumb: "设置 › 高级",
        group: "settings",
        action: () => input.onOpenSettings(`/settings/advanced/${section.id}`),
      }))
    : [];

  return input.developerMode
    ? [...advancedItems, ...tabItems, ...libraryItems]
    : [...tabItems, ...advancedItems, ...libraryItems];
}
