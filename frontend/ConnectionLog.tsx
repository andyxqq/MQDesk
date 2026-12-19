import { useState } from "react";
import { ArrowLeft, Copy, Search, Trash2 } from "lucide-react";
import type { LogEntry } from "./connectionEvents";

function format(entry: LogEntry) {
  return `${entry.stamp}  ${entry.level}  ${entry.text}`;
}

export function ConnectionLog({
  entries,
  back,
  copy,
  clear,
}: {
  entries: LogEntry[];
  back: () => void;
  copy: (text: string) => void;
  clear: () => void;
}) {
  const [level, setLevel] = useState("全部");
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const visible = entries
    .filter(
      (entry) =>
        (level === "全部" || entry.level === level) &&
        format(entry).toLowerCase().includes(search),
    )
    .reverse();
  const copyLabel =
    visible.length === entries.length ? "复制全部日志" : "复制筛选结果";
  return (
    <section className="panel connection-log" aria-label="连接日志">
      <header>
        <button className="icon" title="返回消息记录" onClick={back}>
          <ArrowLeft />
        </button>
        <h2>连接日志</h2>
        <select
          aria-label="日志级别"
          value={level}
          onChange={(e) => setLevel(e.target.value)}
        >
          {["全部", "信息", "警告", "错误"].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <div className="grow" />
        <label className="search">
          <Search />
          <input
            type="search"
            placeholder="搜索日志"
            aria-label="搜索日志"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          className="icon"
          title={copyLabel}
          disabled={!visible.length}
          onClick={() => copy(visible.map(format).join("\n"))}
        >
          <Copy />
        </button>
        <button
          className="icon"
          title="清空连接日志"
          disabled={!entries.length}
          onClick={clear}
        >
          <Trash2 />
        </button>
      </header>
      <div className="event-list">
        {!visible.length && (
          <div className="empty">
            {entries.length ? "没有匹配的日志" : "暂无连接日志"}
          </div>
        )}
        {visible.map((entry, index) => (
          <div className="event-row" key={visible.length - index}>
            <time>{entry.stamp}</time>
            <strong data-level={entry.level}>{entry.level}</strong>
            <span>{entry.text}</span>
            <button
              className="icon"
              title="复制单条日志"
              onClick={() => copy(format(entry))}
            >
              <Copy />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
