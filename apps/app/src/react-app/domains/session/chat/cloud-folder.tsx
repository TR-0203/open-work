import { useCallback, useRef, useState } from "react";
import { CLOUD_CHAT_MAX_FILES, CLOUD_CHAT_MAX_FILE_BYTES } from "@openwork/types/den/remote-sessions";
import { formatAttachmentBytes } from "@/app/lib/v2-prompt-context";
import type { ComposerAttachment } from "@/app/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cloudFileInfo } from "@/react-app/kernel/cloud-chat-send";
import { FOLDER_SCAN_LIMIT, type FolderReview, type FolderSelection } from "../surface/composer/folder-attachments";
import { resolveAttachmentFileMetadata } from "../sync/attachment-file-part";

export type CloudFolderVerdict = {
  folder: FolderSelection;
  bytes: number;
  problem: string | null;
};

const SMALLER = "请选择更小的文件夹，或减少附加的文件数量。";

function count(total: number, _one: string, many: string) {
  return `${total.toLocaleString("zh-CN")} ${many}`;
}

function folderProblem(folder: FolderSelection, bytes: number, attached: readonly ComposerAttachment[]) {
  const name = `“${folder.name}”`;
  if (!folder.files.length) return `${name} 中没有可添加的文件。`;
  if (folder.more) {
    return `${name} 包含超过 ${count(FOLDER_SCAN_LIMIT, "个文件", "个文件")}。单条消息最多可包含 ${CLOUD_CHAT_MAX_FILES} 个文件。${SMALLER}`;
  }
  if (attached.length + folder.files.length > CLOUD_CHAT_MAX_FILES) {
    const already = attached.length ? `，且当前消息已包含 ${attached.length} 个文件` : "";
    return `${name} 包含 ${count(folder.files.length, "个文件", "个文件")}${already}。单条消息最多可包含 ${CLOUD_CHAT_MAX_FILES} 个文件。${SMALLER}`;
  }
  const attachedBytes = attached.reduce((total, attachment) => total + attachment.file.size, 0);
  if (attachedBytes + bytes > CLOUD_CHAT_MAX_FILE_BYTES) {
    const already = attachedBytes ? `，且当前消息已包含 ${formatAttachmentBytes(attachedBytes)}` : "";
    return `${name} 大小为 ${formatAttachmentBytes(bytes)}${already}。单条消息最多可包含 ${formatAttachmentBytes(CLOUD_CHAT_MAX_FILE_BYTES)} 的文件。${SMALLER}`;
  }
  const taken = new Set(attached.flatMap(({ path }) => path ? [path] : []));
  for (const { file, path } of folder.files) {
    const { filename, mime } = resolveAttachmentFileMetadata(file);
    let sent = path;
    try {
      sent = cloudFileInfo(filename, mime, path).path ?? path;
    } catch {
      return `由于文件名或文件夹层级过深，无法发送“${path}”。请重命名或移动该文件，或逐个附加其他文件。`;
    }
    if (taken.has(sent)) return `“${path}”已附加到此消息中。请先移除它，或选择其他文件夹。`;
    taken.add(sent);
  }
  return null;
}

export function reviewCloudFolder(folder: FolderSelection, attached: readonly ComposerAttachment[]): CloudFolderVerdict {
  const bytes = folder.files.reduce((total, { file }) => total + file.size, 0);
  return { folder, bytes, problem: folderProblem(folder, bytes, attached) };
}

export function ConfirmCloudFolder({ verdict, close, add }: { verdict: CloudFolderVerdict; close: () => void; add: () => void }) {
  const { folder, bytes, problem } = verdict;
  const leftOut = folder.skipped
    ? `已跳过 ${count(folder.skipped, "个隐藏或系统项", "个隐藏或系统项")}。`
    : null;
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent data-cloud-folder-review={problem ? "blocked" : "ready"}>
      <DialogHeader>
        <DialogTitle>{problem ? `无法添加“${folder.name}”` : `将“${folder.name}”添加到此消息？`}</DialogTitle>
        <DialogDescription>
          {problem
            ? `${problem} 未附加任何文件。`
            : `${count(folder.files.length, "个文件", "个文件")}，${formatAttachmentBytes(bytes)}。此消息将附带一份副本，之后设备上的更改不会同步。`}
        </DialogDescription>
      </DialogHeader>
      {problem ? null : <ul className="max-h-48 overflow-auto rounded-lg bg-muted px-3 py-2 text-sm">
        {folder.files.map(({ path }) => <li key={path} className="wrap-anywhere py-0.5">{path}</li>)}
      </ul>}
      {leftOut ? <p className="text-sm text-muted-foreground">{leftOut}</p> : null}
      <DialogFooter>
        {problem ? <Button onClick={close}>确定</Button> : <>
          <Button variant="outline" onClick={close}>取消</Button>
          <Button onClick={add}>添加文件夹</Button>
        </>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

type Pending = { verdict: CloudFolderVerdict; resolve: (added: boolean) => void };

export function useCloudFolderReview() {
  const [pending, setPending] = useState<Pending | null>(null);
  const current = useRef<Pending | null>(null);
  const finish = useCallback((added: boolean) => {
    current.current?.resolve(added);
    current.current = null;
    setPending(null);
  }, []);
  const review = useCallback<FolderReview>((folder, attached) => new Promise<boolean>((resolve) => {
    current.current?.resolve(false);
    const verdict = reviewCloudFolder(folder, attached);
    current.current = { verdict, resolve: added => resolve(added && !verdict.problem) };
    setPending(current.current);
  }), []);
  const dialog = pending
    ? <ConfirmCloudFolder verdict={pending.verdict} close={() => finish(false)} add={() => finish(true)} />
    : null;
  return { review, dialog };
}
