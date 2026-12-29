import type { ReactNode, Ref } from "react";

export function ComposerFrame({ children, panelRef, topAccessory }: {
  children: ReactNode;
  panelRef?: Ref<HTMLDivElement>;
  topAccessory?: ReactNode;
}) {
  return (
    <div ref={panelRef} className="@container/composer relative overflow-visible rounded-[18px] border border-foreground/22 hover:border-foreground/32 focus-within:border-foreground/48 bg-dls-surface shadow-[0_1px_3px_rgba(15,23,42,0.06)] focus-within:shadow-[0_2px_10px_rgba(15,23,42,0.09)] transition-all">
      {topAccessory ? <div className="relative z-10">{topAccessory}</div> : null}
      {children}
    </div>
  );
}
