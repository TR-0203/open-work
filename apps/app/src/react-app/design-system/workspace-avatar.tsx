/** @jsxImportSource react */
import { Folder, FolderOpen } from "lucide-react";

import {
  resolveWorkspaceAvatarColor,
  workspaceAvatarColor,
  workspaceAvatarInitials,
} from "./workspace-avatar-utils";

export type WorkspaceAvatarProps = {
  workspaceId: string;
  label: string;
  imageUrl?: string | null;
  color?: string | null;
  sizeClass?: string;
  open?: boolean;
};

export { workspaceAvatarColor, workspaceAvatarInitials, resolveWorkspaceAvatarColor };

export function WorkspaceAvatar({
  workspaceId: _workspaceId,
  label,
  imageUrl,
  color,
  sizeClass = "size-4",
  open = false,
}: WorkspaceAvatarProps) {
  const trimmedUrl = imageUrl?.trim() ?? "";
  if (trimmedUrl) {
    return (
      <img
        src={trimmedUrl}
        alt=""
        className={`${sizeClass} shrink-0 rounded-sm object-cover`}
        draggable={false}
        data-workspace-avatar=""
      />
    );
  }

  const trimmedColor = color?.trim() ?? "";
  const customColor = /^#[0-9A-Fa-f]{6}$/.test(trimmedColor) ? trimmedColor : null;
  const Icon = open ? FolderOpen : Folder;

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center leading-none"
      role="presentation"
      aria-hidden="true"
      data-workspace-avatar=""
      title={label}
    >
      <Icon
        className={`${sizeClass} shrink-0 ${customColor ? "" : "text-current"}`}
        strokeWidth={1.75}
        style={customColor ? { color: customColor, fill: `${customColor}1F` } : undefined}
      />
    </span>
  );
}
