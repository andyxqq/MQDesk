import { useEffect, useState } from "react";
import { formatStamp, readMessages } from "./archive";
import type { Message } from "./desktop";
import { displayPayload } from "./payload";
import { Modal } from "./Modal";
import { tr } from "./i18n";

export function PreviousMessage({
  current,
  archive,
  profileId,
  logs,
  real,
  close,
}: {
  current: Message;
  archive: boolean;
  profileId: string;
  logs: Message[];
  real: boolean;
  close: () => void;
}) {
  const [previous, setPrevious] = useState<Message>();
  const [status, setStatus] = useState(tr("加载中…"));
  // Snapshot the list at invocation. Incoming messages must not move the baseline.
  useEffect(() => {
    const controller = new AbortController();
    async function lookup() {
      if (!archive || !real) {
        const index = archive
          ? Number(current.id.slice(8)) - 1
          : logs.findIndex((m) => m.id === current.id);
        for (let i = index - 1; i >= 0; i--) {
          const row = logs[i];
          if (row.topic === current.topic && row.sent === current.sent)
            return row;
        }
        return;
      }
      const [row] = await readMessages(
        profileId,
        {
          previousTo: Number(current.id.slice(8)),
          topic: "",
          direction: "all",
          from: 0,
          to: 0,
          before: 0,
          limit: 1,
        },
        undefined,
        controller.signal,
      );
      if (row)
        return {
          ...row,
          id: `archive-${row.id}`,
          stamp: formatStamp(new Date(row.timestamp)),
        };
    }
    lookup()
      .then((row) => {
        if (controller.signal.aborted) return;
        if (row) setPrevious(row);
        else setStatus(tr("未找到同一 Topic、同方向的上一条消息"));
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setStatus(tr("读取消息失败：{{error}}", { error: String(error) }));
      });
    return () => controller.abort();
  }, [current, profileId, archive, real]);
  return (
    <Modal title={tr("与上一条对比")} close={close} className="previous-dialog">
      <strong>{current.topic}</strong>
      <div className="previous-pair">
        {[previous, current].map((row, index) => (
          <section key={index}>
            <h3>
              {index ? tr("当前消息") : tr("上一条消息")} · {row?.stamp}
            </h3>
            <pre>{row ? displayPayload(row) : status}</pre>
          </section>
        ))}
      </div>
    </Modal>
  );
}
