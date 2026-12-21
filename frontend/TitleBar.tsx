import { useEffect, useState } from "react";
import { Copy, Minus, Square, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { desktopWindow, isMac } from "./desktop";
import { BrandMark } from "./BrandMark";

function WindowControls({ onError }: { onError: (message: string) => void }) {
  const { t } = useTranslation();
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
    void action().catch(() => onError(t("log.window.operationFailed")));
  };
  if (isMac) {
    return (
      <div className="traffic-lights" role="group" aria-label={t("log.window.controls")}>
        <button aria-label={t("log.window.close")} onClick={() => run(controls.close)}>
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <circle cx="6" cy="6" r="6" fill="#ff5f57" />
            <path d="M3.5 3.5l5 5m0-5-5 5" stroke="#7d1710" strokeWidth="1.3" />
          </svg>
        </button>
        <button aria-label={t("log.window.minimize")} onClick={() => run(controls.minimize)}>
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <circle cx="6" cy="6" r="6" fill="#ffbd2e" />
            <path d="M2.5 6h7" stroke="#805500" strokeWidth="1.4" />
          </svg>
        </button>
        <button
          aria-label={t("log.window.fullscreen")}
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
    <div className="window-controls" role="group" aria-label={t("log.window.controls")}>
      <button
        aria-label={t("log.window.minimize")}
        title={t("log.window.minimize")}
        onClick={() => run(controls.minimize)}
      >
        <Minus />
      </button>
      <button
        aria-label={maximized ? t("log.window.restore") : t("log.window.maximize")}
        title={maximized ? t("log.window.restore") : t("log.window.maximize")}
        onClick={() => run(controls.toggleMaximize)}
      >
        {maximized ? <Copy /> : <Square />}
      </button>
      <button
        className="window-close"
        aria-label={t("log.window.close")}
        title={t("log.window.close")}
        onClick={() => run(controls.close)}
      >
        <X />
      </button>
    </div>
  );
}

export function TitleBar({ onError, children }: { onError: (message: string) => void; children?: React.ReactNode }) {
  return (
    <header className="titlebar">
      <span className="titlebar-brand">
        <BrandMark /> MQ Desk
      </span>
      {children}
      {desktopWindow && <WindowControls onError={onError} />}
    </header>
  );
}
