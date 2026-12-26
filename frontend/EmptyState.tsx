import { Inbox, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({
  title,
  icon: Icon = Inbox,
  children,
}: {
  title: string;
  icon?: LucideIcon;
  children?: ReactNode;
}) {
  return (
    <div className="workspace-empty">
      <Icon aria-hidden="true" />
      <strong>{title}</strong>
      {children}
    </div>
  );
}
