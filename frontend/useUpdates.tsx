import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { desktopCall, updateChannel, isWindows } from "./desktop";
import { Modal } from "./Modal";
import { version } from "./package.json";

type Release = {
  version: string;
  notes: string;
  size: number;
  installable: boolean;
};
const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;
const autoKey = "mqdesk.autoUpdateCheck";
const lastKey = "mqdesk.lastUpdateCheck";

export function useUpdates() {
  const { t } = useTranslation();
  const [auto, setAuto] = useState(
    () => localStorage.getItem(autoKey) !== "false",
  );
  const [checking, setChecking] = useState(false);
  const [release, setRelease] = useState<Release>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<{ bytes: number; speed: number }>();
  const cancelling = useRef(false);
  const pending = useRef(false);
  async function check(manual: boolean) {
    if (pending.current) return;
    pending.current = true;
    setChecking(true);
    setMessage("");
    setError("");
    try {
      const info = await desktopCall<Release>("CheckUpdate");
      localStorage.setItem(lastKey, String(Date.now()));
      if (info.version) {
        if (
          manual ||
          localStorage.getItem("mqdesk.skipVersion") !== info.version
        )
          setRelease(info);
      } else if (manual) setMessage("update.current");
    } catch {
      if (manual) setMessage("update.failed");
    } finally {
      pending.current = false;
      setChecking(false);
    }
  }
  useEffect(() => {
    if (!isWindows || !auto) return;
    const timer = setTimeout(() => {
      if (
        Date.now() - Number(localStorage.getItem(lastKey)) >= 86400000 &&
        !document.querySelector("dialog[open]")
      )
        void check(false);
    }, 1500);
    return () => clearTimeout(timer);
  }, [auto]);
  async function install(info: Release) {
    cancelling.current = false;
    setError("");
    setProgress({ bytes: 0, speed: 0 });
    const channel = updateChannel(setProgress);
    try {
      await desktopCall("InstallUpdate", info.version, channel);
    } catch {
      if (!cancelling.current) setError("update.installFailed");
      setProgress(undefined);
    } finally {
      channel.close();
    }
  }
  function close() {
    if (progress) {
      if (progress.bytes === release?.size) return;
      cancelling.current = true;
      void desktopCall("CancelUpdate").catch(() =>
        setError("update.cancelFailed"),
      );
      return;
    }
    setRelease(undefined);
    setError("");
  }
  const manual = (
    <button
      className="btn"
      onClick={() =>
        void desktopCall("OpenReleases").catch(() =>
          setError("update.openFailed"),
        )
      }
    >
      GitHub Releases ↗
    </button>
  );
  const settings = isWindows && (
    <section className="settings-section">
      <label className="settings-row">
        {t("update.auto")}
        <input
          role="switch"
          type="checkbox"
          checked={auto}
          onChange={(e) => {
            setAuto(e.target.checked);
            localStorage.setItem(autoKey, String(e.target.checked));
          }}
        />
      </label>
      <div className="settings-row">
        <button
          className="btn"
          disabled={checking}
          onClick={() => void check(true)}
        >
          {t(checking ? "update.checking" : "update.check")}
        </button>
        {message === "update.failed" && manual}
      </div>
      <p role="status">
        {message && t(message)}
        {!release && error && t(error)}
      </p>
    </section>
  );
  const dialog = release && (
    <Modal
      title={t(
        !progress
          ? "update.available"
          : progress.bytes === release.size
            ? "update.preparing"
            : "update.downloading",
      )}
      close={close}
      className="update-dialog"
    >
      <strong>
        v{version} → v{release.version}
      </strong>
      {progress ? (
        <div className="update-progress">
          <progress
            aria-label={t("update.downloading")}
            max={release.size}
            value={progress.bytes}
          />
          <div>
            {Math.floor((progress.bytes * 100) / release.size)}% ·{" "}
            {mb(progress.bytes)} / {mb(release.size)} · {mb(progress.speed)}/s
          </div>
        </div>
      ) : (
        <>
          {release.size > 0 && <small> · {mb(release.size)}</small>}{" "}
          {release.notes && <div className="update-notes">{release.notes}</div>}
        </>
      )}
      <p>{t(release.installable ? "update.warning" : "update.manual")}</p>
      {error && <p role="alert">{t(error)}</p>}
      <footer>
        {progress ? (
          <button
            className="btn"
            disabled={progress.bytes === release.size}
            onClick={close}
          >
            {t("update.cancel")}
          </button>
        ) : (
          <>
            {error || !release.installable ? (
              manual
            ) : (
              <button
                className="btn"
                onClick={() => {
                  localStorage.setItem("mqdesk.skipVersion", release.version);
                  close();
                }}
              >
                {t("update.skip")}
              </button>
            )}
            <button className="btn" onClick={close}>
              {t("update.later")}
            </button>
            {release.installable && (
              <button
                className="btn primary"
                onClick={() => void install(release)}
              >
                {t(error ? "update.retry" : "update.now")}
              </button>
            )}
          </>
        )}
      </footer>
    </Modal>
  );
  return { settings, dialog };
}
