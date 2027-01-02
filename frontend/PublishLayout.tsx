import {
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Ellipsis } from "lucide-react";
import { tr } from "./i18n";
import {
  resolvePublishFolded,
  resolvePublishHeight,
  updateProfilePrefs,
} from "./workspaceState";

type PublishMode = "normal" | "folded" | "maximized";

export function usePublishLayout(connection: string, persist = true) {
  const modeByProfile = useRef(new Map<string, PublishMode>());
  const loadedConnection = useRef(connection);
  const readInitialMode = (profileId: string): PublishMode => {
    const saved = modeByProfile.current.get(profileId);
    if (saved) return saved;
    return resolvePublishFolded(profileId) ? "folded" : "normal";
  };
  const [mode, setMode] = useState<PublishMode>(() => readInitialMode(connection));
  const [height, setHeight] = useState<number | undefined>(() =>
    resolvePublishHeight(connection),
  );
  useLayoutEffect(() => {
    if (loadedConnection.current === connection) return;
    loadedConnection.current = connection;
    setMode(readInitialMode(connection));
    setHeight(resolvePublishHeight(connection));
  }, [connection]);

  function change(next: PublishMode, save = persist) {
    modeByProfile.current.set(connection, next);
    setMode(next);
    // Do not persist transient "maximized" mode across restarts.
    if (next !== "maximized") {
      updateProfilePrefs(connection, { publishFolded: next === "folded" }, save);
    }
  }
  function clearConnection(profileId: string) {
    modeByProfile.current.delete(profileId);
  }
  function resize(bar: HTMLElement, delta: number, save: boolean) {
    const panel = bar.nextElementSibling!;
    const main = bar.parentElement!;
    const requested = panel.getBoundingClientRect().height - delta;
    main.style.setProperty("--publish-height", requested + "px");
    if (save) {
      const actual = Math.round(panel.getBoundingClientRect().height);
      main.style.setProperty("--publish-height", actual + "px");
      setHeight(actual);
      updateProfilePrefs(connection, { publishHeight: actual }, persist);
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
      updateProfilePrefs(connection, { publishHeight: undefined }, persist);
    },
  };
  return { mode, change, clearConnection, splitter, height };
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
