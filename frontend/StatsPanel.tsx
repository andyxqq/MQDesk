import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Modal, dismissModal } from "./Modal";
import {
  MAX_TOPIC_STATS,
  formatByteRate,
  formatMsgRate,
  formatUptime,
  type MessageStatsStore,
  type TopicStatsRow,
} from "./messageStats";
import i18n, { tr } from "./i18n";
import "./statsPanel.css";

type SortColumn =
  | "topic"
  | "rxCount"
  | "txCount"
  | "rxRate"
  | "txRate"
  | "totalBytes"
  | "lastRxAt";

function formatLocalTime(ms: number) {
  if (!ms) return "—";
  return new Date(ms).toLocaleTimeString(
    i18n.language === "en-US" ? "en-US" : "zh-CN",
    {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    },
  );
}

export function formatTotalBytes(bytes: number, compact = false) {
  if (bytes < 1024) return `${bytes} B`;
  const unit = Math.min(4, Math.floor(Math.log2(bytes) / 10));
  const value = (bytes / 1024 ** unit).toFixed(unit === 1 ? 1 : 2);
  return `${value} ${["B", "KiB", "MiB", "GiB", "TiB"][unit]}${compact ? "" : ` (${bytes} B)`}`;
}

export function ConnectionRates({ id, store, onClick }: { id: string; store: MessageStatsStore; onClick: React.MouseEventHandler<HTMLButtonElement> }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick(n => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const { rxRate, txRate } = store.rates(id);
  return (
    <button className="connection-rates" aria-haspopup="dialog" title={tr("查看消息统计详情")} onClick={onClick}>
      ↓ {formatMsgRate(rxRate)} ↑ {formatMsgRate(txRate)} {tr("条/s")}
    </button>
  );
}

export function StatsDialog({
  connectionId,
  connectionName,
  statsStore,
  close,
}: {
  connectionId: string;
  connectionName: string;
  statsStore: MessageStatsStore;
  close: () => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [sortCol, setSortCol] = useState<SortColumn>("rxRate");
  const [sortDesc, setSortDesc] = useState(true);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const snap = useMemo(
    () => statsStore.snapshot(connectionId, nowMs),
    [statsStore, connectionId, nowMs],
  );

  const sortedTopics = useMemo(() => {
    const rows = snap.topics.slice();
    const dir = sortDesc ? -1 : 1;
    rows.sort((a: TopicStatsRow, b: TopicStatsRow) => {
      if (a.isOther !== b.isOther) return a.isOther ? 1 : -1;
      if (sortCol === "topic") return a.topic.localeCompare(b.topic) * dir;
      const diff = a[sortCol] - b[sortCol];
      if (diff !== 0) return diff * dir;
      return a.topic.localeCompare(b.topic);
    });
    return rows;
  }, [snap.topics, sortCol, sortDesc]);

  function toggleSort(col: SortColumn) {
    if (sortCol === col) setSortDesc((v) => !v);
    else {
      setSortCol(col);
      setSortDesc(col !== "topic");
    }
  }

  const unitMsg = tr("条/s");
  const columns: {
    key: SortColumn;
    label: string;
    numeric?: boolean;
  }[] = [
    { key: "topic", label: "Topic" },
    { key: "rxCount", label: tr("接收"), numeric: true },
    { key: "txCount", label: tr("发送"), numeric: true },
    { key: "rxRate", label: tr("接收速率"), numeric: true },
    { key: "txRate", label: tr("发送速率"), numeric: true },
    { key: "totalBytes", label: tr("累计字节"), numeric: true },
    { key: "lastRxAt", label: tr("最后接收"), numeric: true },
  ];

  return (
    <Modal
      title={tr("{{name}} · 消息统计", { name: connectionName || tr("连接") })}
      close={close}
      className="stats-dialog"
    >
      <div className="stats-body">
        <div className="stats-grid">
          <div className="stats-card">
            <span className="stats-card-label">{tr("在线时长")}</span>
            <strong
              className={`stats-card-value ${snap.online ? "online" : "offline"}`}
            >
              {snap.online ? formatUptime(snap.uptimeMs) : tr("离线")}
            </strong>
            <span className="stats-card-sub">
              {snap.online ? tr("连续在线") : tr("当前未连接")}
            </span>
          </div>
          <div className="stats-card">
            <span className="stats-card-label">{tr("累计接收")}</span>
            <strong className="stats-card-value">{snap.rx}</strong>
            <span className="stats-card-sub">
              {formatTotalBytes(snap.rxBytes)}
            </span>
          </div>
          <div className="stats-card">
            <span className="stats-card-label">{tr("累计发送")}</span>
            <strong className="stats-card-value">{snap.tx}</strong>
            <span className="stats-card-sub">
              {formatTotalBytes(snap.txBytes)}
            </span>
          </div>
          <div className="stats-card">
            <span className="stats-card-label">{tr("接收速率（5 秒）")}</span>
            <strong className="stats-card-value">
              {`${formatMsgRate(snap.rxRate)} ${unitMsg}`}
            </strong>
            <span className="stats-card-sub">
              {formatByteRate(snap.rxByteRate)}
            </span>
          </div>
          <div className="stats-card">
            <span className="stats-card-label">{tr("发送速率（5 秒）")}</span>
            <strong className="stats-card-value">
              {`${formatMsgRate(snap.txRate)} ${unitMsg}`}
            </strong>
            <span className="stats-card-sub">
              {formatByteRate(snap.txByteRate)}
            </span>
          </div>
          <div className="stats-card">
            <span className="stats-card-label">{tr("异常断线 / 最近重连")}</span>
            <strong className="stats-card-value">{snap.disconnectCount}</strong>
            <span className="stats-card-sub">
              {tr("最近重连：{{time}}", {
                time: formatLocalTime(snap.lastReconnectAt),
              })}
            </span>
          </div>
        </div>

        <div className="stats-section-head">
          <strong>{tr("Topic 明细")}</strong>
          <small>
            {tr("{{count}} 项", { count: snap.topics.length })}
          </small>
        </div>

        {snap.truncated && (
          <div className="stats-truncated-note" role="status">
            {tr(
              "Topic 数量超过上限（{{limit}}），其余 {{omitted}} 个主题已合并为「其他」，全局总数与速率仍准确无误。",
              { limit: MAX_TOPIC_STATS, omitted: snap.omittedTopics },
            )}
          </div>
        )}

        <div className="stats-table-wrap">
          {!sortedTopics.length ? (
            <p className="stats-empty">{tr("暂无消息统计")}</p>
          ) : (
            <table className="stats-table">
              <thead>
                <tr>
                  {columns.map((col) => {
                    const active = sortCol === col.key;
                    return (
                      <th
                        key={col.key}
                        className={col.numeric ? "num" : undefined}
                        aria-sort={
                          active
                            ? sortDesc
                              ? "descending"
                              : "ascending"
                            : "none"
                        }
                      >
                        <button
                          type="button"
                          className={`stats-sort-btn${active ? " active" : ""}`}
                          onClick={() => toggleSort(col.key)}
                        >
                          {col.label}
                          {active &&
                            (sortDesc ? (
                              <ArrowDown size={12} />
                            ) : (
                              <ArrowUp size={12} />
                            ))}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {sortedTopics.map((row) => (
                  <tr key={row.topic}>
                    <td
                      className={`topic-cell${row.isOther ? " other-topic" : ""}`}
                      title={row.isOther ? tr("其他主题汇总") : row.topic}
                    >
                      {row.isOther ? tr("其他") : row.topic}
                    </td>
                    <td className="num">{row.rxCount}</td>
                    <td className="num">{row.txCount}</td>
                    <td className="num">
                      {`${formatMsgRate(row.rxRate)} ${unitMsg} · ${formatByteRate(row.rxByteRate)}`}
                    </td>
                    <td className="num">
                      {`${formatMsgRate(row.txRate)} ${unitMsg} · ${formatByteRate(row.txByteRate)}`}
                    </td>
                    <td className="num">{`${row.totalBytes} B`}</td>
                    <td className="num">{formatLocalTime(row.lastRxAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <footer>
        <span className="stats-refresh-note">
          {tr("按每秒自动刷新；不含协议头与 Topic 开销")}
        </span>
        <button type="button" className="btn" onClick={dismissModal}>
          {tr("关闭")}
        </button>
      </footer>
    </Modal>
  );
}
