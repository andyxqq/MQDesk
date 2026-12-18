import { useEffect, useState } from "react";
import { Activity, Copy, Minus, Square, X } from "lucide-react";
import { desktopWindow, isMac } from "./desktop";

function WindowControls({ onError }: { onError: (message: string) => void }) {
  const [maximized, setMaximized] = useState(false);
  const controls = desktopWindow;

  useEffect(() => {
    if (!controls || isMac) return;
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
  if (isMac) {
    return (
      <div className="traffic-lights" role="group" aria-label="窗口控制">
        <button aria-label="关闭窗口" onClick={() => run(controls.close)}>
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <circle cx="6" cy="6" r="6" fill="#ff5f57" />
            <path d="M3.5 3.5l5 5m0-5-5 5" stroke="#7d1710" strokeWidth="1.3" />
          </svg>
        </button>
        <button aria-label="最小化" onClick={() => run(controls.minimize)}>
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <circle cx="6" cy="6" r="6" fill="#ffbd2e" />
            <path d="M2.5 6h7" stroke="#805500" strokeWidth="1.4" />
          </svg>
        </button>
        <button
          aria-label="切换全屏"
          onClick={(event) =>
            run(
              event.altKey
                ? controls.toggleMaximize
                : controls.toggleFullScreen,
            )
          }
        >
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <circle cx="6" cy="6" r="6" fill="#28c840" />
            <path d="M3 3h4.5L3 7.5zM9 9H4.5L9 4.5z" fill="#005d16" />
          </svg>
        </button>
      </div>
    );
  }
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
