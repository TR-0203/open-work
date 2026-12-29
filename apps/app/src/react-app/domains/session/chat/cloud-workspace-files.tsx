import { CLOUD_CHAT_MAX_FILES, CLOUD_CHAT_MAX_FILE_BYTES } from "@openwork/types/den/remote-sessions";
import type { OpenworkServerClient } from "@/app/lib/openwork-server";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ComposerSessionState } from "../surface/composer-state-store";
import { COMPOSER_DRAFT_TOKEN_RE } from "../surface/composer/composer-pills";
import { decodeComposerMentionValue, encodeComposerMentionValue } from "../surface/composer/mention-encoding";
import { resolveAttachmentFileMetadata } from "../sync/attachment-file-part";

export type CloudWorkspaceFiles = {
  workspaceId: string | null;
  client: Pick<OpenworkServerClient, "downloadWorkspaceFile"> | null;
  searchFiles: (query: string) => Promise<string[]>;
};

export function workspaceMentions(state: Pick<ComposerSessionState, "mentions" | "draft">, history: readonly string[]) {
  const paths = new Set<string>();
  for (const token of state.draft.split(COMPOSER_DRAFT_TOKEN_RE)) {
    if (!token.startsWith("@")) continue;
    const path = decodeComposerMentionValue(token.slice(1));
    if (Object.hasOwn(state.mentions, path) && state.mentions[path] === "file" && !history.includes(path)) paths.add(path);
  }
  return [...paths];
}

export async function attachWorkspaceCopies(state: ComposerSessionState, paths: string[], source: CloudWorkspaceFiles) {
  const { workspaceId, client } = source;
  if (!workspaceId || !client || paths.some(path => !path || /[\\:\p{Cc}]/u.test(path) || path.split("/").some(part => !part || part === "." || part === ".."))) {
    throw new Error("请从此工作区选择文件，或从您的设备附加文件。");
  }
  if (state.attachments.length + paths.length > CLOUD_CHAT_MAX_FILES) throw new Error(`每次最多发送 ${CLOUD_CHAT_MAX_FILES} 个文件。`);
  const attachments = [...state.attachments];
  let size = attachments.reduce((total, entry) => total + entry.file.size, 0);
  const replacements = new Map<string, string>();
  for (const path of paths) {
    const { data, contentType } = await client.downloadWorkspaceFile(workspaceId, path, { fileScope: "workspace" });
    size += data.byteLength;
    if (size > CLOUD_CHAT_MAX_FILE_BYTES) throw new Error("请选择更小的文件。云端对话每条消息最多支持 20 MiB。");
    const file = new File([data], path.split("/").at(-1) || "file", { type: contentType ?? "" });
    const { filename, mime, kind } = resolveAttachmentFileMetadata(file);
    const id = crypto.randomUUID();
    attachments.push({ file, id, name: filename, size: file.size, mimeType: mime, kind });
    replacements.set(`@${encodeComposerMentionValue(path)}`, `[attachment ${id}]`);
  }
  const draft = state.draft.split(COMPOSER_DRAFT_TOKEN_RE).map(token => replacements.get(token) ?? token).join("");
  return { ...state, attachments, draft };
}

export function ConfirmCloudFiles({ paths, close, send }: { paths: string[]; close: () => void; send: () => void }) {
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>将{paths.length === 1 ? "此文件" : "这些文件"}发送到云端？</DialogTitle>
        <DialogDescription>此对话将保留一份副本，之后您电脑上的更改不会同步。</DialogDescription>
      </DialogHeader>
      <ul className="max-h-48 overflow-auto rounded-lg bg-muted px-3 py-2 text-sm">
        {paths.map(path => <li key={path} className="wrap-anywhere py-0.5">{path}</li>)}
      </ul>
      <DialogFooter>
        <Button variant="outline" onClick={close}>取消</Button>
        <Button onClick={send}>发送到云端</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
