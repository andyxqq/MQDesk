import { useEffect, useState } from "react";
import { Activity, Copy, Minus, Square, X } from "lucide-react";
import { desktopWindow } from "./desktop";

function WindowControls({ onError }: { onError: (message: string) => void }) {
  const [maximized, setMaximized] = useState(false);
  const controls = desktopWindow;

  useEffect(() => {
    if (!controls) return;
    let frame = 0;
    let revision = 0;
    const sync = () => {
      const current = ++revision;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        void controls
          .isMaximized()
          .then((value) => {
            if (current === revision) setMaximized(value);
          })
          .catch(console.error);
      });
    };
    sync();
    window.addEventListener("resize", sync);
    return () => {
      revision++;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", sync);
    };
  }, [controls]);

  if (!controls) return null;
  const run = (action: () => Promise<void>) => {
    void action().catch(() => onError("窗口操作失败"));
  };
  return (
    <div className="window-controls" role="group" aria-label="窗口控制">
      <button
        aria-label="最小化"
        title="最小化"
        onClick={() => run(controls.minimize)}
      >
        <Minus />
      </button>
      <button
        aria-label={maximized ? "还原" : "最大化"}
        title={maximized ? "还原" : "最大化"}
        onClick={() => run(controls.toggleMaximize)}
      >
        {maximized ? <Copy /> : <Square />}
      </button>
      <button
        className="window-close"
        aria-label="关闭窗口"
        title="关闭窗口"
        onClick={() => run(controls.close)}
      >
        <X />
      </button>
    </div>
  );
}

export function TitleBar({ onError }: { onError: (message: string) => void }) {
  return (
    <header className="titlebar">
      <span className="titlebar-brand">
        <Activity size={17} strokeWidth={2.6} /> MQ Desk
      </span>
      {desktopWindow && <WindowControls onError={onError} />}
    </header>
  );
}
