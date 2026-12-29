import { useState } from "react";
import type { TextComposerProps } from "@/react-app/kernel/text-composer-slot";
import { ComposerPlusMenu } from "./composer-plus-menu";

const SECTIONS = ["skills", "connectors"] as const;

export function TextComposerTools({ tools, disabled, insert, returnFocus, onAttach }: {
  onAttach?: () => void;
  tools: NonNullable<TextComposerProps["tools"]>;
  disabled: boolean;
  insert: (text: string) => void;
  returnFocus: () => HTMLElement | null;
}) {
  const [open, setOpen] = useState(false);
  return <ComposerPlusMenu
    disabled={disabled}
    open={open && !disabled}
    onOpenChange={(next) => { if (!disabled) setOpen(next); }}
    loading={tools.loading}
    sections={SECTIONS}
    skills={tools.skills.map(skill => ({ name: skill.title, description: skill.description, path: skill.title }))}
    connectors={tools.connections.map(connection => ({
      key: connection.name, name: connection.name, connecting: false, signIn: null, note: connection.lockedByOrganization ? "已被组织策略阻止" : connection.blocked ? "管理访问权限" : null,
    }))}
    plugins={[]}
    agents={[]}
    commands={[]}
    files={[]}
    attachmentsEnabled={Boolean(onAttach)}
    attachmentsDisabledReason={onAttach ? null : "此处暂不支持附件。"}
    onAttach={() => onAttach?.()}
    onPick={item => {
      if (item.kind === "skill") {
        if (!tools.skills.find(skill => skill.title === item.skill.name)?.granted) tools.onManage("skills");
        else insert(`使用“${item.skill.name}”技能。`);
      }
      if (item.kind === "connector") {
        if (item.connector.note) tools.onManage("connectors");
        else insert(`使用 ${item.connector.name}。`);
      }
    }}
    onConnect={() => {}}
    onManage={section => { if (section === "skills" || section === "connectors") tools.onManage(section); }}
    returnFocus={returnFocus}
  />;
}
