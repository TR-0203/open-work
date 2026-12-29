import type { AutomationList } from "@openwork/types/automations";

import { isMissedAutomationRun } from "./automation-format";

export type AutomationFailureNotice = {
  runId: string;
  automationId: string;
  name: string;
  title: string;
  body: string;
  missed?: { desktopRunsAhead: boolean };
};

export type MissedRunOffer = { run: "desktop" | "cloud" | null; moveToCloud: boolean };

const NAME_LIMIT = 80;

function shortName(name: string): string {
  const trimmed = name.trim() || "自动化任务";
  return trimmed.length > NAME_LIMIT ? `${trimmed.slice(0, NAME_LIMIT - 1)}…` : trimmed;
}

export function automationFailureNotices(
  items: AutomationList["items"],
  watermark: number | null,
): { notices: AutomationFailureNotice[]; watermark: number } {
  const finished = items.flatMap((item) => {
    const run = item.latestRun;
    return run && typeof run.finishedAt === "number" ? [{ item, run, finishedAt: run.finishedAt }] : [];
  });
  const latest = finished.reduce((max, entry) => Math.max(max, entry.finishedAt), watermark ?? 0);
  if (watermark === null) return { notices: [], watermark: latest };
  const notices = finished
    .filter((entry) => entry.finishedAt > watermark)
    .sort((a, b) => a.finishedAt - b.finishedAt)
    .flatMap(({ item, run }): AutomationFailureNotice[] => {
      const name = shortName(item.automation.name);
      const notice = { runId: run.id, automationId: item.automation.id, name };
      if (isMissedAutomationRun(run)) {
        if (item.automation.state === "archived" || item.automation.state === "needs_attention") return [];
        return [{
          ...notice,
          title: `${name} 未运行`,
          body: run.error?.message.trim() || "没有桌面端及时接管此运行。",
          missed: {
            desktopRunsAhead: item.automation.state === "active" && item.automation.nextDueAt !== null
              && (item.revision.executionTarget ?? "desktop") === "desktop",
          },
        }];
      }
      if (run.status !== "failed") return [];
      const needsConnection = run.error?.code === "connection_action_required";
      return [{
        ...notice,
        title: needsConnection ? `${name} 需要连接` : `${name} 运行失败`,
        body: run.error?.message.trim() || "运行在完成前停止，请在自动化任务中打开查看原因。",
      }];
    });
  return { notices, watermark: latest };
}

export function missedRunOffer(input: { desktopRunsAhead: boolean; onDesktop: boolean; cloudAvailable: boolean }): MissedRunOffer {
  return {
    run: input.onDesktop ? "desktop" : input.cloudAvailable ? "cloud" : null,
    moveToCloud: input.cloudAvailable && input.desktopRunsAhead,
  };
}

export function missedRunBody(reason: string, offer: MissedRunOffer): string {
  if (!offer.run) return `${reason} 请在桌面端保持 OpenWork 开启并登录，以便下次运行正常启动。`;
  const run = offer.run === "cloud" ? "立即在云端运行" : "立即运行";
  return offer.moveToCloud
    ? `${reason} ${run}，或将其迁移到云端，以便桌面端离线时也能运行。`
    : `${reason} ${run}以补全本次运行。`;
}
