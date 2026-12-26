import {
  useState,
  type PointerEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Ellipsis } from "lucide-react";
import { tr } from "./i18n";

const heightKey = "mqdesk.publishHeight";
const foldedKey = "mqdesk.publishFolded";

export function usePublishLayout() {
  const [mode, setMode] = useState<"normal" | "folded" | "maximized">(() =>
    localStorage.getItem(foldedKey) === "1" ? "folded" : "normal",
  );
  const [height, setHeight] = useState(
    () => Number(localStorage.getItem(heightKey)) || undefined,
  );
  function change(next: typeof mode) {
    setMode(next);
    localStorage.setItem(foldedKey, next === "folded" ? "1" : "0");
  }
  function resize(bar: HTMLElement, delta: number, save: boolean) {
    const panel = bar.nextElementSibling!;
    const main = bar.parentElement!;
    const requested = panel.getBoundingClientRect().height - delta;
    main.style.setProperty("--publish-height", requested + "px");
    if (save) {
      const actual = panel.getBoundingClientRect().height;
      main.style.setProperty("--publish-height", actual + "px");
      setHeight(actual);
      localStorage.setItem(heightKey, String(actual));
    }
  }
  const splitter = {
    onPointerDown(event: PointerEvent) {
      if (event.button === 0 && event.isPrimary)
        event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const bar = event.currentTarget;
      if (bar.hasPointerCapture(event.pointerId))
        resize(
          bar,
          event.clientY -
            bar.getBoundingClientRect().top -
            bar.offsetHeight / 2,
          false,
        );
    },
    onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
      resize(event.currentTarget, 0, true);
    },
    onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      resize(event.currentTarget, event.key === "ArrowUp" ? -16 : 16, true);
    },
    onDoubleClick(event: React.MouseEvent<HTMLDivElement>) {
      event.currentTarget.parentElement!.style.removeProperty(
        "--publish-height",
      );
      setHeight(undefined);
      localStorage.removeItem(heightKey);
    },
  };
  return { mode, change, splitter, height };
}

export function PublishActions({
  compact,
  children,
}: {
  compact: boolean;
  children: ReactNode;
}) {
  if (!compact) return <>{children}</>;
  return (
    <>
      <button
        className="icon"
        title={tr("更多发布操作")}
        aria-label={tr("更多发布操作")}
        popoverTarget="publish-actions"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const menu = document.getElementById("publish-actions")!;
          menu.style.left =
            Math.max(8, Math.min(rect.left, window.innerWidth - 200)) + "px";
          menu.style.bottom = window.innerHeight - rect.top + 6 + "px";
        }}
      >
        <Ellipsis />
      </button>
      <div
        id="publish-actions"
        popover="auto"
        className="create-menu"
        onClick={(event) => event.currentTarget.hidePopover()}
      >
        {children}
      </div>
    </>
  );
}
