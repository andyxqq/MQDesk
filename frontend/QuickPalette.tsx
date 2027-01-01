import { validBrokerHost } from "./brokerAddress";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pin, Search, Server, Zap } from "lucide-react";
import { Modal } from "./Modal";
import { connectionList } from "./connectionList";
import type { QuickCommand } from "./quickCommands";
import { tr } from "./i18n";
import "./quickPalette.css";

export type PaletteConnection = {
  id: string;
  name: string;
  host: string;
  client: string;
  group: string;
  online: boolean;
};

type PaletteItem =
  | { kind: "connection"; id: string; conn: PaletteConnection; pinned: boolean }
  | { kind: "command"; id: string; command: QuickCommand };

export function QuickPalette({
  connections,
  groups,
  pins,
  currentId,
  commands,
  onSelectConnection,
  onApplyCommand,
  close,
}: {
  connections: readonly PaletteConnection[];
  groups: readonly string[];
  pins: readonly string[];
  currentId: string;
  commands: readonly QuickCommand[];
  onSelectConnection: (id: string) => void;
  onApplyCommand: (command: QuickCommand) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo<PaletteItem[]>(() => {
    const trimmed = query.trim();
    const allGroups = [
      ...new Set([
        ...groups,
        ...connections.map((c) => c.group).filter(Boolean),
      ]),
    ];
    const { sections } = connectionList(
      connections.slice(),
      allGroups,
      [],
      pins.slice(),
      trimmed,
    );
    const connRows: PaletteItem[] = [];
    for (const section of sections) {
      for (const conn of section.items) {
        connRows.push({
          kind: "connection",
          id: `conn:${conn.id}`,
          conn,
          pinned: section.pinned,
        });
      }
    }

    const q = trimmed.toLowerCase();
    const cmdRows = commands
      .filter(
        (cmd) =>
          !q ||
          cmd.name.toLowerCase().includes(q) ||
          cmd.topic.toLowerCase().includes(q),
      )
      .map<PaletteItem>((command) => ({
        kind: "command",
        id: `cmd:${command.id}`,
        command,
      }));

    return [...connRows, ...cmdRows];
  }, [connections, groups, pins, commands, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-palette-index="${activeIndex}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function activate(item: PaletteItem | undefined) {
    if (!item) return;
    close();
    if (item.kind === "connection") {
      onSelectConnection(item.conn.id);
    } else {
      onApplyCommand(item.command);
    }
  }

  const connItems = items.filter((item) => item.kind === "connection");
  const cmdItems = items.filter((item) => item.kind === "command");

  return (
    <Modal title={tr("快速查找")} close={close} className="palette-dialog">
      <div className="palette-search-row">
        <Search size={16} aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          aria-label={tr("搜索连接或快捷指令")}
          placeholder={tr("搜索连接或快捷指令…")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              if (items.length)
                setActiveIndex((i) => Math.min(items.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              if (items.length) setActiveIndex((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              activate(items[activeIndex]);
            }
          }}
        />
      </div>
      <div className="palette-list" role="listbox" ref={listRef}>
        {!items.length && (
          <div className="palette-empty">{tr("没有匹配的连接或快捷指令")}</div>
        )}
        {connItems.length > 0 && (
          <div className="palette-group-title">{tr("连接（仅切换）")}</div>
        )}
        {connItems.map((item, idx) => {
          const { conn, pinned } = item;
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              data-palette-index={idx}
              aria-selected={activeIndex === idx}
              className="palette-item"
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => activate(item)}
            >
              <span
                className={`palette-dot${conn.online ? " online" : ""}`}
                aria-hidden="true"
              />
              <Server size={14} aria-hidden="true" />
              <span className="palette-item-main">
                <span className="palette-item-title">
                  <span>{conn.name}</span>
                  {pinned && <Pin size={12} aria-label={tr("已置顶")} />}
                  {conn.id === currentId && (
                    <span className="palette-tag">{tr("当前")}</span>
                  )}
                  {conn.group && (
                    <span className="palette-tag">{conn.group}</span>
                  )}
                </span>
                <span className="palette-item-sub">
                  {validBrokerHost(conn.host) ? conn.host : "—"} · {conn.client}
                </span>
              </span>
            </button>
          );
        })}
        {cmdItems.length > 0 && (
          <div className="palette-group-title">{tr("快捷指令（仅填入）")}</div>
        )}
        {cmdItems.map((item, offset) => {
          const idx = connItems.length + offset;
          const { command } = item;
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              data-palette-index={idx}
              aria-selected={activeIndex === idx}
              className="palette-item"
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => activate(item)}
            >
              <Zap size={14} aria-hidden="true" />
              <span className="palette-item-main">
                <span className="palette-item-title">
                  <span>{command.name}</span>
                  <span className="palette-tag">{command.format}</span>
                </span>
                <span className="palette-item-sub">{command.topic}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="palette-footer">
        <span>{tr("↑ / ↓ 选择 · Enter 执行 · Esc 关闭")}</span>
        <span>{tr("{{count}} 项结果", { count: items.length })}</span>
      </div>
    </Modal>
  );
}
