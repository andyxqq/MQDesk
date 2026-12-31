import { type ReactNode } from "react";

export function Icon({
  title,
  children,
  onClick,
  active = false,
}: {
  title: string;
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      className={"icon " + (active ? "active" : "")}
      aria-label={title}
      title={title}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
