import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Eye, RefreshCw, X } from "lucide-react";
import {
  builtinTemplateVariables,
  previewPayloadTemplate,
  supportsPayloadTemplate,
} from "./payloadTemplate";
import type { PayloadFormat } from "./payload";
import type { Variables } from "./topicVariables";
import { tr } from "./i18n";
import "./payloadTemplate.css";

export function TemplateInsertMenu({
  variables,
  onInsert,
  direction = "up",
  disabled = false,
}: {
  variables: Variables;
  onInsert: (expr: string) => void;
  direction?: "up" | "down";
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = () => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    const menuWidth = 320;
    const spaceAbove = rect.top - gap - margin;
    const spaceBelow = window.innerHeight - rect.bottom - gap - margin;
    const preferUp =
      direction === "up"
        ? spaceAbove >= 160 || spaceAbove >= spaceBelow
        : spaceBelow < 160 && spaceAbove > spaceBelow;
    const left = Math.max(
      margin,
      Math.min(rect.left, window.innerWidth - menuWidth - margin),
    );
    if (preferUp) {
      setCoords({
        left,
        bottom: window.innerHeight - rect.top + gap,
        maxHeight: Math.max(120, Math.min(400, spaceAbove)),
      });
    } else {
      setCoords({
        left,
        top: rect.bottom + gap,
        maxHeight: Math.max(120, Math.min(400, spaceBelow)),
      });
    }
  };

  useLayoutEffect(() => {
    if (open) updatePosition();
    else setCoords(null);
  }, [open, direction]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        !btnRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      )
        setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    const onResize = () => updatePosition();
    const onScroll = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) updatePosition();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  const userEntries = Object.entries(variables);

  const portalTarget = btnRef.current?.closest("dialog") ?? document.body;

  return (
    <div className="template-menu-wrap">
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        title={tr("插入动态变量")}
        onClick={() => setOpen((v) => !v)}
      >
        {tr("插入变量")}
        <ChevronDown size={13} />
      </button>
      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            className="template-menu"
            role="menu"
            aria-label={tr("插入动态变量")}
            style={{
              left: `${coords.left}px`,
              top: coords.top !== undefined ? `${coords.top}px` : undefined,
              bottom:
                coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
              maxHeight: `${coords.maxHeight}px`,
            }}
          >
            {userEntries.length > 0 && (
              <>
                <div className="template-menu-heading">{tr("连接变量")}</div>
                {userEntries.map(([name, val]) => (
                  <button
                    key={name}
                    type="button"
                    role="menuitem"
                    className="template-menu-item"
                    onClick={() => {
                      onInsert(`\${${name}}`);
                      setOpen(false);
                    }}
                  >
                    <code>{`\${${name}}`}</code>
                    <small title={val}>{val}</small>
                  </button>
                ))}
              </>
            )}
            <div className="template-menu-heading">{tr("内置动态变量")}</div>
            {builtinTemplateVariables.map((item) => (
              <button
                key={item.token}
                type="button"
                role="menuitem"
                className="template-menu-item"
                onClick={() => {
                  onInsert(item.expr);
                  setOpen(false);
                }}
              >
                <code>{item.expr}</code>
                <small>{item.description()}</small>
              </button>
            ))}
          </div>,
          portalTarget,
        )}
    </div>
  );
}

export function TemplatePreviewBox({
  template,
  format,
  variables,
  clientId,
  nextSeq,
  compact = false,
  onClose,
}: {
  template: string;
  format: PayloadFormat;
  variables: Variables;
  clientId: string;
  nextSeq: number;
  compact?: boolean;
  onClose?: () => void;
}) {
  const [tick, setTick] = useState(0);
  const result = previewPayloadTemplate(template, {
    format,
    variables,
    clientId,
    peekIncrement: () => nextSeq,
  });
  // Read tick so clicking refresh produces a fresh random/time sample without touching counters.
  void tick;

  return (
    <div
      className={`template-preview-box${compact ? " compact" : ""}${result.error ? " error" : ""}`}
      role={result.error ? "alert" : "status"}
    >
      <div className="template-preview-head">
        <strong>{result.error ? tr("动态变量校验失败") : tr("预览实际消息")}</strong>
        {!result.error && <span>{`${result.bytes} B`}</span>}
        <span className="grow" />
        <button
          type="button"
          className="icon"
          title={tr("刷新示例")}
          aria-label={tr("刷新示例")}
          onClick={() => setTick((t) => t + 1)}
        >
          <RefreshCw size={12} />
        </button>
        {onClose && (
          <button
            type="button"
            className="icon"
            title={tr("关闭预览")}
            aria-label={tr("关闭预览")}
            onClick={onClose}
          >
            <X size={12} />
          </button>
        )}
      </div>
      <pre>{result.error ?? (result.text || tr("（空消息）"))}</pre>
      <div className="template-preview-note">
        {tr("预览不消耗序号，发送时会重新生成时间、UUID 和随机数。")}
      </div>
    </div>
  );
}

export function TemplateToggleLabel({
  format,
  checked,
  onChange,
}: {
  format: PayloadFormat;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const supported = supportsPayloadTemplate(format);
  return (
    <label
      className={`template-toggle${supported ? "" : " disabled"}`}
      title={
        supported
          ? tr("启用后将解析 ${变量} 与内置动态变量")
          : tr("仅 Text 和 JSON 支持动态变量，HEX/Base64 按原始字节处理")
      }
    >
      <input
        type="checkbox"
        checked={supported && checked}
        disabled={!supported}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{tr("动态变量")}</span>
    </label>
  );
}

export function TemplatePreviewButton({
  open,
  disabled,
  onClick,
}: {
  open: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={open}
      title={tr("预览实际消息")}
      onClick={onClick}
    >
      <Eye size={14} />
      {tr("预览")}
    </button>
  );
}
