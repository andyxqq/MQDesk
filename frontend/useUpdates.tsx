import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { desktopCall, updateChannel, isDesktop, isLinux, isMac, isWindows } from "./desktop";
import { Modal } from "./Modal";
import { ReleaseNotes } from "./ReleaseNotes";
import { version } from "./package.json";

type Release = {
  version: string;
  notes: string;
  size: number;
  installable: boolean;
  portable: boolean;
};
const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;
const supportsUpdates = isWindows || isMac || isLinux;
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
  const [hidden, setHidden] = useState(false);
  const [retry, setRetry] = useState(0);
  const [ready, setReady] = useState(false);
  const [scheduled, setScheduled] = useState(false);
  const [busy, setBusy] = useState(false);
  const cancelling = useRef(false);
  const pending = useRef(false);
  async function check(manual: boolean) {
    if (pending.current || release) return;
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
    if (!supportsUpdates || !auto) return;
    const timer = setTimeout(() => {
      if (
        Date.now() - Number(localStorage.getItem(lastKey)) >= 86400000 &&
        !document.querySelector("dialog[open]")
      )
        void check(false);
    }, 1500);
    return () => clearTimeout(timer);
  }, [auto]);
  async function download(info: Release) {
    cancelling.current = false;
    setError("");
    setProgress({ bytes: 0, speed: 0 });
    const channel = updateChannel((value) => {
      setRetry(value.retry);
      if (!value.retry) setProgress(value);
    });
    try {
      await desktopCall("DownloadUpdate", info.version, channel);
      if (!cancelling.current) setReady(true);
    } catch {
      if (!cancelling.current) setError("update.installFailed");
    } finally {
      setProgress(undefined);
      setRetry(0);
      channel.close();
    }
  }
  async function cancel() {
    cancelling.current = true;
    setBusy(true);
    try {
      await desktopCall("CancelUpdate");
      setReady(false);
      setScheduled(false);
      setError("");
      setHidden(false);
      setRelease(undefined);
    } catch {
      cancelling.current = false;
      setError("update.cancelFailed");
    } finally {
      setBusy(false);
    }
  }
  async function install(onExit: boolean) {
    setBusy(true);
    try {
      if (isMac && await desktopCall<boolean>("UpdateBusy")) {
        setError("update.busy");
        return;
      }
      await desktopCall("InstallUpdate", release!.version, onExit);
      setScheduled(onExit);
      setHidden(onExit);
      setError("");
    } catch {
      setError("update.installFailed");
    } finally {
      setBusy(false);
    }
  }
  function close() {
    if (busy) return;
    if (progress || ready) {
      setHidden(true);
      return;
    }
    setRelease(undefined);
    setHidden(false);
    setError("");
  }
  const percent =
    progress && release ? Math.floor((progress.bytes * 100) / release.size) : 0;
  const label = scheduled
    ? t("update.scheduled")
    : ready
      ? t("update.ready")
      : retry
        ? t("update.retrying", { count: retry })
        : progress
          ? t("update.downloading") + " " + percent + "%"
          : error
            ? t("update.failedShort")
            : t("update.available");
  const status = hidden && release && (
    <button className="btn update-status" onClick={() => setHidden(false)}>
      {label}
    </button>
  );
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
  const settings = supportsUpdates && (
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
          onClick={() => (release ? setHidden(false) : void check(true))}
        >
          {release ? label : t(checking ? "update.checking" : "update.check")}
        </button>
        {message === "update.failed" && manual}
      </div>
      <p role="status">
        {message && t(message)}
        {!release && error && t(error)}
      </p>
    </section>
  );
  const openLink = isDesktop
    ? (url: string) => {
        void desktopCall("OpenExternal", url).catch(() =>
          setError("update.openFailed"),
        );
      }
    : undefined;
  const dialog = release && !hidden && (
    <Modal title={label} close={close} className="update-dialog">
      <div className="update-meta">
        <strong>
          v{version} → v{release.version}
        </strong>
        {!progress && release.size > 0 && <small>{mb(release.size)}</small>}
      </div>
      {progress ? (
        <div className="update-progress">
          <progress
            aria-label={t("update.downloading")}
            max={release.size}
            value={progress.bytes}
          />
          <div>
            <strong>{percent}%</strong>
            <span>{mb(progress.bytes)} / {mb(release.size)}</span>
            <span>{mb(progress.speed)}/s</span>
          </div>
        </div>
      ) : (
        release.notes && (
          <ReleaseNotes notes={release.notes} onOpenLink={openLink} />
        )
      )}
      <p>
        {t(
          !release.installable
            ? "update.manual"
            : ready
              ? "update.warning"
              : "update.backgroundHint",
        )}
      </p>
      {isLinux && release.installable && !release.portable && (
        <p>{t("update.debHint")}</p>
      )}
      {isMac && (ready || !release.installable) && <p>{t("update.macHint")}</p>}
      {error && <p role="alert">{t(error)}</p>}
      <footer>
        {ready || progress ? (
          <>
            <button
              className="btn"
              disabled={busy}
              onClick={() => void cancel()}
            >
              {t(ready ? "update.discard" : "update.cancel")}
            </button>
            {!ready && (
              <button className="btn primary" onClick={close}>
                {t("update.background")}
              </button>
            )}
            {ready && !scheduled && (
              <button
                className="btn"
                disabled={busy}
                onClick={() => void install(true)}
              >
                {t("update.onExit")}
              </button>
            )}
            {ready && (
              <button
                className="btn primary"
                disabled={busy}
                onClick={() => void install(false)}
              >
                {t("update.install")}
              </button>
            )}
          </>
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
                onClick={() => void download(release)}
              >
                {t(error ? "update.retry" : "update.now")}
              </button>
            )}
          </>
        )}
      </footer>
    </Modal>
  );
  return { settings, dialog, status };
}
