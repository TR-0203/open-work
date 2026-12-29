import type { DenExternalMcpConnection } from "@/app/lib/den";
import { isOrgMcpConnectionReady } from "@/react-app/kernel/connector-ready";

type ConnectedAppStarter = { title: string; description: string; prompt: string };

const googleOrMicrosoft = (name: string): ConnectedAppStarter => ({
  title: `查看 ${name} 日历`,
  description: "查看未来七天的日程安排。",
  prompt: `我在 ${name} 未来七天有哪些日程安排？请给我一份简短摘要，不要修改任何事件。`,
});

const google = googleOrMicrosoft("Google Workspace");
const microsoft = googleOrMicrosoft("Microsoft 365");
const other: ConnectedAppStarter = {
  title: "试用已连接的应用",
  description: "了解可以查询哪些信息，且不做任何修改。",
  prompt: "使用我刚连接的应用可以查询哪些信息？请给我三个只读示例，不要修改任何内容。",
};

export function isReadyStarterConnection(connection: DenExternalMcpConnection): boolean {
  return !connection.setupRequired && !connection.issuerReviewRequired
    && connection.credentialHealth !== "reconnect_required" && connection.readiness?.status !== "could_not_verify"
    && (connection.authType !== "none" || connection.readiness?.status === "ready")
    && isOrgMcpConnectionReady(connection);
}

const servicesByHost = new Map([
  ["mcp.slack.com", "slack"], ["mcp.linear.app", "linear"], ["mcp.notion.com", "notion"],
  ["api.githubcopilot.com", "github"], ["mcp.granola.ai", "granola"],
  ["mcp.context7.com", "context7"], ["mcp.exa.ai", "exa"], ["gmail.googleapis.com", "gmail"],
]);

export function hasOrganizationStarterPrompts(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(prompt => typeof prompt === "string" && prompt.trim().length > 0);
}

function liveArtifact(title: string, description: string, task: string): ConnectedAppStarter {
  return {
    title, description,
    prompt: `创建一个私密实时成品，用于${task} 打开或刷新时通过我的连接获取最新数据，不要修改源数据或分享任何内容。`,
  };
}

export function connectedAppStarter(connection: DenExternalMcpConnection, artifactsEnabled = false): ConnectedAppStarter {
  if (connection.nativeProviderKey === "google-workspace") return google;
  if (connection.nativeProviderKey === "microsoft-365") return microsoft;
  const url = URL.canParse(connection.url) ? new URL(connection.url) : null;
  const service = (url?.protocol === "https:" && !url.port && !url.username && !url.password ? servicesByHost.get(url.hostname) : undefined)
    ?? connection.name.trim().toLowerCase();
  switch (service) {
    case "google workspace": return google;
    case "microsoft 365": return microsoft;
    case "gmail":
      return { title: "查看 Gmail 邮件", description: "查找最近可能需要回复的邮件。",
        prompt: "在 Gmail 中，过去两个工作日内有哪些邮件可能需要回复？请附带链接进行总结，不要发送、归档或修改任何内容。" };
    case "slack":
      if (artifactsEnabled) return liveArtifact("追踪 Slack 待办消息", "查看最近提及你并需要回复的讨论串。",
        "列出过去两个工作日内需要我回复的 Slack 提及和讨论串，按频道分组并附上每条消息的链接。");
      return { title: "查看 Slack 消息", description: "查找最近需要你关注的提及和消息。",
        prompt: "在 Slack 中，总结过去两个工作日内需要我关注的提及和讨论串，附上原消息链接，不要发送任何消息。" };
    case "linear":
      if (artifactsEnabled) return liveArtifact("追踪我的 Linear 问题", "按状态筛选未完成问题并优先显示阻塞项。",
        "展示我的未完成 Linear 问题，包含链接、状态和优先级，优先排列阻塞项并支持按状态筛选。");
      return { title: "查看我的 Linear 问题", description: "以简明表格查看未完成的问题。",
        prompt: "有哪些未完成的 Linear 问题分配给了我？请返回一个包含问题、状态和负责人的简短表格，在问题列附上链接，不要修改 Linear 中的任何内容。" };
    case "notion":
      if (artifactsEnabled) return liveArtifact("创建 Notion 跟进追踪表", "查看需要跟进的联系人及时间安排。",
        "追踪 Notion 中的外联跟进情况，显示联系人、上次联系时间和下次跟进时间，逾期项排在最前。如果数据源不明确，请询问我要使用哪个 Notion 数据库。");
      return { title: "查找最近更新的 Notion 页面", description: "获取你可以访问的近期更新页面链接。",
        prompt: "查找我可以访问的最近更新的 Notion 页面，给我一份附带链接的简短列表，不要编辑任何内容。" };
    case "github":
      if (artifactsEnabled) return liveArtifact("创建 GitHub 审查队列", "查看等待你审查的 Pull Request。",
        "显示等待我审查的 GitHub Pull Request，按时间从旧到新排序，包含仓库、作者、等待时长和每个 PR 的链接。");
      return { title: "查看我的 GitHub 待审查项", description: "查看等待你审查的 Pull Request。",
        prompt: "有哪些 GitHub Pull Request 正在等待我审查？请附上链接，不要发表评论或修改任何内容。" };
    case "granola":
      return { title: "回顾会议跟进事项", description: "在最近的 Granola 会议记录中查找待办事项。",
        prompt: "本周我的 Granola 会议记录中分配给我哪些跟进事项？请附上笔记链接，不要编辑任何内容。" };
    case "context7":
      return { title: "查阅开发文档", description: "从最新文档中获取使用示例。",
        prompt: "使用 Context7 查找关于 useState 的最新 React 文档，用简短示例说明函数式更新并附上来源链接。" };
    case "exa":
      return { title: "尝试网页搜索", description: "查找几个可信来源并附带链接。",
        prompt: "使用 Exa 查找三篇可靠的番茄工作法介绍文章，为每个来源提供简短摘要和链接。" };
    default:
      return other;
  }
}

export function readyConnectedAppStarters(connections: readonly DenExternalMcpConnection[] = [], preferredId?: string, artifactsEnabled = false): ConnectedAppStarter[] {
  const timestamp = (item: DenExternalMcpConnection) => item.connectedAt ? Date.parse(item.connectedAt) || 0 : 0;
  const starters = connections.filter(isReadyStarterConnection).sort((left, right) =>
    Number(right.id === preferredId) - Number(left.id === preferredId) || timestamp(right) - timestamp(left)
  ).map(connection => connectedAppStarter(connection, artifactsEnabled));
  const specific = starters.filter(starter => starter !== other);
  return [...new Map((specific.length ? specific : starters).map(starter => [starter.title, starter])).values()].slice(0, 2);
}

export function canSeedConnectedAppDraft(input: {
  liveText?: string;
  savedText?: string;
  attachments?: readonly unknown[];
  pasteParts?: readonly unknown[];
  queued?: readonly unknown[];
}): boolean {
  return !input.liveText && !input.savedText && !input.attachments?.length && !input.pasteParts?.length && !input.queued?.length;
}

export function isConnectedAppReturnCurrent(
  attempt: { sequence: number; navigation: number; workspaceId: string },
  current: { sequence: number; navigation: number; workspaceId: string },
): boolean {
  return attempt.sequence === current.sequence && attempt.navigation === current.navigation
    && attempt.workspaceId === current.workspaceId;
}
