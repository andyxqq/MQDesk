import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DatabaseZap } from "lucide-react";
import { useTranslation } from "react-i18next";
import { acknowledgeArchiveError, archiveHealth, type ArchiveHealth } from "./archive";
import { tr } from "./i18n";
import { Modal } from "./Modal";

export function ArchiveStatus({ target, profileId, name, policy, clear }: {
  target: HTMLElement | null;
  profileId: string;
  name: string;
  policy: () => void;
  clear: () => boolean;
}) {
  const { t, i18n } = useTranslation();
  const [snapshot, setSnapshot] = useState<{ id: string; health: ArchiveHealth }>();
  const [open, setOpen] = useState(false);
  const [ack, setAck] = useState<"idle" | "pending" | "failed">("idle");
  const [clearBusy, setClearBusy] = useState(false);
  const nextRead = useRef(0);
  const [acknowledged, setAcknowledged] = useState(-1);
  useEffect(() => {
    setOpen(false);
    if (!profileId) return;
    let stopped = false;
    let timer: number;
    async function poll() {
      nextRead.current = performance.now() + 1000;
      try {
        const health = await archiveHealth(profileId);
        if (!stopped) setSnapshot({ id: profileId, health });
      } catch {
        if (!stopped) setSnapshot(undefined);
      }
      if (!stopped) timer = window.setTimeout(poll, 1000);
    }
    timer = window.setTimeout(poll, Math.ceil(nextRead.current - performance.now()));
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [profileId]);

  if (!profileId) return null;
  const h = snapshot?.id === profileId ? snapshot.health : undefined;
  const error = h?.lastError && h.failed > acknowledged;
  const state = !h ? "unavailable" : error || (h.enabled && h.writeFailed) ? "failed" : !h.enabled ? "off" : h.backlogged ? "busy" : "ok";
  const label = t(`archiveHealth.${state}`);
  const unknown = t("archiveHealth.unknown");
  const time = (ms: number) => ms > 0 ? new Date(ms).toLocaleString(i18n.language) : unknown;
  function size(bytes: number) {
    if (bytes < 0) return unknown;
    if (bytes < 1024) return `${bytes} B`;
    const unit = Math.min(4, Math.floor(Math.log2(bytes) / 10));
    return `${(bytes / 1024 ** unit).toFixed(1)} ${["B", "KiB", "MiB", "GiB", "TiB"][unit]}`;
  }
  async function acknowledge(failed: number) {
    setAck("pending");
    try {
      await acknowledgeArchiveError(failed);
      setAcknowledged(failed);
      setAck("idle");
    } catch {
      setAck("failed");
    }
  }
  return (
    <>
      {target && createPortal(
        <div className="archive-status" role="status">
          <button data-state={state} title={label} aria-label={label} aria-haspopup="dialog" onClick={() => { setClearBusy(false); setOpen(true); }}>
            <DatabaseZap aria-hidden="true" />
            <span className="archive-label">{label}</span>
            {h && <span className="archive-size"> · {size(h.databaseBytes)}</span>}
          </button>
        </div>,
        target,
      )}
      {open && (
        <Modal title={t("archiveHealth.title")} close={() => setOpen(false)} className="archive-health">
          <strong role="status">{label}</strong>
          {h && (
            <dl>
              <dt>{t("archiveHealth.queue")}</dt><dd>{h.queued} / {h.capacity}</dd>
              <dt>{t("archiveHealth.written")}</dt><dd>{h.committed}</dd>
              <dt>{t("archiveHealth.loss")}</dt><dd>{h.failed}</dd>
              <dt>{t("archiveHealth.profile", { name })}</dt><dd>{h.profileFailed}</dd>
              <dt>{t("archiveHealth.db")}</dt><dd>{size(h.databaseBytes)}</dd>
              <dt>{t("archiveHealth.free")}</dt><dd>{size(h.freeBytes)}</dd>
              <dt>{t("archiveHealth.success")}</dt><dd>{time(h.lastSuccess)}</dd>
            </dl>
          )}
          {h?.enabled && h.writeFailed && !error && <p>{t("archiveHealth.waiting")}</p>}
          {h && error && (
            <section>
              <strong>{t("archiveHealth.error")} · {time(h.lastErrorAt)}</strong>
              <p>{h.lastError}</p>
              {!h.writeFailed && <p>{t("archiveHealth.recovered")}</p>}
              <button className="btn" disabled={ack === "pending"} onClick={() => acknowledge(h.failed)}>
                {t("archiveHealth.ack")}
              </button>
              {ack === "failed" && <p role="alert">{t("archiveHealth.ackFailed")}</p>}
            </section>
          )}
          {clearBusy && <p role="alert">{t("archiveHealth.clearBusy")}</p>}
          <footer>
            <button className="btn" onClick={() => { setOpen(false); policy(); }}>{tr("全局归档设置")}</button>
            <button className="btn danger" onClick={() => {
              if (clear()) setOpen(false);
              else setClearBusy(true);
            }}>{tr("清空归档")}</button>
          </footer>
        </Modal>
      )}
    </>
  );
}
