import { useRef, useState } from "react";
import { PERSONAL_AGENT_IMAGE_MAX_BYTES, PERSONAL_AGENT_IMAGES_MAX, personalAgentImageSchema, type PersonalAgentImage } from "@openwork/types/den/personal-agents";
import type { AgentsRuntime } from "./agents-runtime";

export type AgentDraftImage = PersonalAgentImage & { url: string };
export function useAgentImages(runtime: AgentsRuntime, agentId: string) {
  const [items, setItems] = useState<AgentDraftImage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const pending = useRef(false);
  const current = useRef(items);
  current.current = items;
  return {
    items, busy, error,
    clear: () => setItems([]),
    restore: (images: AgentDraftImage[]) => setItems(current => current.length ? current : images),
    onRemove: (id: string) => setItems(current => current.filter(image => image.id !== id)),
    onAdd: async (files: File[]) => {
      if (pending.current) return;
      if (files.length + current.current.length > PERSONAL_AGENT_IMAGES_MAX) { setError("最多附加 4 张图片，请移除一张后重试。"); return; }
      if (files.some(file => !["image/png", "image/jpeg", "image/gif", "image/webp"].includes(file.type) || !file.size || file.size > PERSONAL_AGENT_IMAGE_MAX_BYTES)) {
        setError("请选择单张不超过 5 MB 的 PNG、JPEG、GIF 或 WebP 图片。"); return;
      }
      pending.current = true; setBusy(true); setError(undefined);
      try {
        for (const file of files) {
          const url = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file);
          });
          const image = personalAgentImageSchema.parse(await runtime.client.uploadPersonalAgentThreadImage(runtime.organizationId, agentId,
            { name: file.name || "image.png", mediaType: file.type, data: url.slice(url.indexOf(",") + 1) }));
          setItems(current => [...current, { ...image, url }]);
        }
      } catch { setError("无法附加图片，请重试。"); }
      finally { pending.current = false; setBusy(false); }
    },
  };
}
