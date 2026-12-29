/** @jsxImportSource react */
import { MonitorSmartphone } from "lucide-react";

import { surfaceCardClass } from "../workspace/modal-styles";
import { registerExtensionConfig } from "./extension-registry";

const openWorkBrowserConfigFactory = () => <OpenWorkBrowserConfig />;

registerExtensionConfig("openwork.browser.settings", openWorkBrowserConfigFactory);
registerExtensionConfig("openwork-browser", openWorkBrowserConfigFactory);

function OpenWorkBrowserConfig() {
  return (
    <div className={`${surfaceCardClass} space-y-3 p-4`}>
      <div className="flex items-start gap-3">
        <MonitorSmartphone className="mt-0.5 size-4 shrink-0 text-blue-11" />
        <div className="space-y-1 text-[13px] leading-relaxed text-dls-secondary">
          <div className="font-medium text-dls-text">默认已就绪</div>
          <div>每次对话都在内置浏览器中使用独立的标签页。会话无需询问即可导航、读取、点击、输入和使用网站工具。当页面需要登录时，请直接在浏览器中登录；你的下一条消息会将控制权交还给 Agent。</div>
          <div>请直接在内置浏览器中登录；你的会话会在各浏览器任务间保持登录状态。你的常规浏览器配置仍保持独立。网站工具支持命令式 WebMCP document API；暂不支持声明式表单和外部浏览器控制。</div>
        </div>
      </div>
    </div>
  );
}
