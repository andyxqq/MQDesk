import { useTranslation } from "react-i18next";
import { useLayoutEffect, useRef } from "react";
import { Copy, Pause, Play, SquarePen, Trash2 } from "lucide-react";
import { tr } from "./i18n";

export type MenuTarget = {
  anchor: HTMLElement;
  x: number;
  y: number;
};

export type SubscriptionMenuTarget = MenuTarget & { topic: string };

export function ContextMenu({
  target,
  label,
  dismiss,
  items,
}: {
  target: MenuTarget;
  label: string;
  dismiss: () => void;
  items: [React.ReactNode, string, () => void, boolean?][];
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current!;
    menu.showPopover();
    const left = Math.min(target.x, window.innerWidth - menu.offsetWidth - 8);
    const top = Math.min(target.y, window.innerHeight - menu.offsetHeight - 8);
    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${Math.max(8, top)}px`;
    menu.querySelector("button")?.focus();
    const outside = (event: Event) => {
      if (!menu.contains(event.target as Node)) dismiss();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    window.addEventListener("blur", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      window.removeEventListener("blur", dismiss);
    };
  }, [target]);

  function perform(action: () => void) {
    target.anchor.focus();
    dismiss();
    action();
  }

  return (
    <div
      className="subscription-menu"
      popover="manual"
      role="menu"
      aria-label={label}
      ref={ref}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          target.anchor.focus();
          dismiss();
          return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key))
          return;
        event.preventDefault();
        const items = Array.from(
          event.currentTarget.querySelectorAll("button"),
        );
        const index = items.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : (index + items.length + (event.key === "ArrowDown" ? 1 : -1)) %
                items.length;
        items[next].focus();
      }}
    >
      {items.map(([icon, text, action, danger]) => (
        <button
          key={text}
          role="menuitem"
          className={danger ? "red" : undefined}
          tabIndex={-1}
          onClick={() => perform(action)}
        >
          {icon} {text}
        </button>
      ))}
    </div>
  );
}

export function SubscriptionMenu({
  target,
  enabled,
  dismiss,
  edit,
  copy,
  toggle,
  remove,
}: {
  target: SubscriptionMenuTarget;
  enabled: boolean;
  dismiss: () => void;
  edit: () => void;
  copy: () => void;
  toggle: () => void;
  remove: () => void;
}) {
  return (
    <ContextMenu
      target={target}
      label={tr("订阅操作 {{topic}}", { topic: target.topic })}
      dismiss={dismiss}
      items={[
        [<SquarePen />, tr("编辑订阅"), edit],
        [<Copy />, tr("复制 Topic"), copy],
        [
          enabled ? <Pause /> : <Play />,
          enabled ? tr("禁用订阅") : tr("启用订阅"),
          toggle,
        ],
        [<Trash2 />, tr("取消订阅"), remove, true],
      ]}
    />
  );
}
