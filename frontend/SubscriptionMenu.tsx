import { useLayoutEffect, useRef } from "react";
import { Pause, Play, SquarePen, Trash2 } from "lucide-react";

export type SubscriptionMenuTarget = {
  topic: string;
  anchor: HTMLElement;
  x: number;
  y: number;
};

export function SubscriptionMenu({
  target,
  enabled,
  dismiss,
  edit,
  toggle,
  remove,
}: {
  target: SubscriptionMenuTarget;
  enabled: boolean;
  dismiss: () => void;
  edit: () => void;
  toggle: () => void;
  remove: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current!;
    menu.showPopover();
    const left = Math.min(target.x, window.innerWidth - menu.offsetWidth - 8);
    const top = Math.min(target.y, window.innerHeight - menu.offsetHeight - 8);
    menu.style.left = `${Math.max(8, left)}px`;
    menu.style.top = `${Math.max(8, top)}px`;
    menu.querySelector("button")?.focus();
  }, [target]);

  function perform(action: () => void) {
    target.anchor.focus();
    dismiss();
    action();
  }

  return (
    <div
      className="subscription-menu"
      popover="auto"
      role="menu"
      aria-label={`订阅操作 ${target.topic}`}
      ref={ref}
      onToggle={(event) => {
        if (event.newState === "closed") dismiss();
      }}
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
      <button role="menuitem" tabIndex={-1} onClick={() => perform(edit)}>
        <SquarePen /> 编辑订阅
      </button>
      <button role="menuitem" tabIndex={-1} onClick={() => perform(toggle)}>
        {enabled ? <Pause /> : <Play />} {enabled ? "禁用订阅" : "启用订阅"}
      </button>
      <button
        role="menuitem"
        className="red"
        tabIndex={-1}
        onClick={() => perform(remove)}
      >
        <Trash2 /> 取消订阅
      </button>
    </div>
  );
}
