import { useState } from "react";
import { ArrowLeft, Copy, Search, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { LogEntry } from "./connectionEvents";
import { tr } from "./i18n";

function format(entry: LogEntry) {
  return `${entry.stamp}  ${tr(entry.level)}  ${entry.text}`;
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
  const { t } = useTranslation();
  const [level, setLevel] = useState("all");
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const levels = ["all", "info", "warning", "error"] as const;
  const levelValues = { info: "信息", warning: "警告", error: "错误" } as const;
  const visible = entries
    .filter(
      (entry) =>
        (level === "all" || entry.level === levelValues[level as keyof typeof levelValues]) &&
        format(entry).toLowerCase().includes(search),
    )
    .reverse();
  const copyLabel =
    visible.length === entries.length ? t("log.copyAll") : t("log.copyFiltered");
  return (
    <section className="panel connection-log" aria-label={t("connectionLog")}>
      <header>
        <button className="icon" title={t("log.back")} onClick={back}>
          <ArrowLeft />
        </button>
        <h2>{t("connectionLog")}</h2>
        <select
          aria-label={t("log.level")}
          value={level}
          onChange={(e) => setLevel(e.target.value)}
        >
          {levels.map((name) => (
            <option key={name} value={name}>{t(`log.${name}`)}</option>
          ))}
        </select>
        <div className="grow" />
        <label className="search">
          <Search />
          <input
            type="search"
            placeholder={t("log.search")}
            aria-label={t("log.search")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button className="icon" title={copyLabel} disabled={!visible.length} onClick={() => copy(visible.map(format).join("\n"))}>
          <Copy />
        </button>
        <button className="icon" title={t("log.clear")} disabled={!entries.length} onClick={clear}>
          <Trash2 />
        </button>
      </header>
      <div className="event-list">
        {!visible.length && <div className="empty">{entries.length ? t("log.noMatch") : t("log.empty")}</div>}
        {visible.map((entry, index) => (
          <div className="event-row" key={visible.length - index}>
            <time>{entry.stamp}</time>
            <strong data-level={entry.level}>{tr(entry.level)}</strong>
            <span>{entry.text}</span>
            <button className="icon" title={t("log.copyOne")} onClick={() => copy(format(entry))}>
              <Copy />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
