import { useQuery } from "@tanstack/react-query";
import type { BrowserSpeechRecognition } from "@openwork/ui/react";
import { desktopBridge, type SpeechDictationEvent } from "@/app/lib/desktop";
import { isDesktopRuntime } from "@/app/lib/runtime-env";

const titles = {
  local: "语音听写 · 在此设备上转录",
  online: "语音听写 · 使用 Windows 在线语音识别转录",
} as const;

export function useDesktopSpeechDictation() {
  const query = useQuery({
    queryKey: ["desktop", "speech-dictation"],
    queryFn: () => desktopBridge.__speechDictationMode(),
    enabled: isDesktopRuntime(),
    staleTime: Infinity,
    retry: false,
  });
  return query.data ? { recognition: DesktopSpeechRecognition, recognitionTitle: titles[query.data], local: query.data === "local" } : {};
}

export class DesktopSpeechRecognition implements BrowserSpeechRecognition {
  lang = "en-US";
  continuous = true;
  interimResults = true;
  onstart: BrowserSpeechRecognition["onstart"] = null;
  onend: BrowserSpeechRecognition["onend"] = null;
  onerror: BrowserSpeechRecognition["onerror"] = null;
  onresult: BrowserSpeechRecognition["onresult"] = null;
  onlevel: BrowserSpeechRecognition["onlevel"] = null;
  onstatus: BrowserSpeechRecognition["onstatus"] = null;
  private readonly id = crypto.randomUUID();
  private unsubscribe: (() => void) | null = null;

  start() {
    const subscribe = window.__OPENWORK_ELECTRON__?.dictation?.onEvent;
    if (!subscribe) throw new Error("桌面语音听写不可用");
    this.unsubscribe = subscribe(event => this.receive(event));
    void desktopBridge.__startSpeechDictation(this.id, this.lang)
      .then(result => result.ok ? undefined : this.fail())
      .catch(() => this.fail());
  }

  stop() { void desktopBridge.__stopSpeechDictation(this.id).catch(() => {}) }

  abort() {
    void desktopBridge.__abortSpeechDictation(this.id).catch(() => {});
    this.close();
  }

  private fail() {
    this.receive({ id: this.id, type: "error", code: "network" });
    this.receive({ id: this.id, type: "end" });
  }

  private close() {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private receive(event: SpeechDictationEvent) {
    if (event.id !== this.id || !this.unsubscribe) return;
    if (event.type === "ready") this.onstart?.();
    else if (event.type === "level") this.onlevel?.(event.level);
    else if (event.type === "status") this.onstatus?.(event.status, event.progress);
    else if (event.type === "result") this.onresult?.({ results: event.segments.map(transcript => [{ transcript }]) });
    else if (event.type === "error") this.onerror?.({ error: event.code });
    else { this.close(); this.onend?.() }
  }
}
