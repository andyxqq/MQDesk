import { useEffect, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import i18n, { tr } from "./i18n";

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function toValue(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parseValue(value: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatTrigger(value: string) {
  const date = parseValue(value);
  if (!date) return "";
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function DateTimePicker({
  label,
  value,
  onChange,
  defaultTime = [0, 0],
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  defaultTime?: [number, number];
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const parsed = parseValue(value);
  const [view, setView] = useState(() => {
    const base = parsed ?? new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });
  const [hour, setHour] = useState(() =>
    parsed ? parsed.getHours() : defaultTime[0],
  );
  const [minute, setMinute] = useState(() =>
    parsed ? parsed.getMinutes() : defaultTime[1],
  );

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        setOpen(false);
      }
    }
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  function openPicker() {
    const base = parseValue(value) ?? new Date();
    setView(new Date(base.getFullYear(), base.getMonth(), 1));
    setHour(parsed ? parsed.getHours() : defaultTime[0]);
    setMinute(parsed ? parsed.getMinutes() : defaultTime[1]);
    setOpen((v) => !v);
  }

  const year = view.getFullYear();
  const month = view.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = new Date();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const weekdays =
    i18n.language === "en-US"
      ? ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
      : ["日", "一", "二", "三", "四", "五", "六"];

  function commitDay(day: number) {
    const next = new Date(year, month, day, hour, minute);
    onChange(toValue(next));
  }

  function applyTime(h: number, m: number) {
    const clampedH = Math.min(23, Math.max(0, Number.isFinite(h) ? h : 0));
    const clampedM = Math.min(59, Math.max(0, Number.isFinite(m) ? m : 0));
    setHour(clampedH);
    setMinute(clampedM);
    const base = parseValue(value) ?? new Date(year, month, today.getDate());
    base.setHours(clampedH, clampedM);
    onChange(toValue(base));
  }

  return (
    <div className="dt-picker" ref={rootRef}>
      <button
        type="button"
        className={`dt-trigger${value ? " has-value" : ""}`}
        aria-label={label}
        aria-expanded={open}
        onClick={openPicker}
      >
        <Calendar aria-hidden="true" />
        <span>{value ? formatTrigger(value) : label}</span>
        {value && (
          <span
            role="button"
            tabIndex={0}
            className="dt-clear"
            aria-label={tr("清除")}
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                onChange("");
              }
            }}
          >
            <X aria-hidden="true" />
          </span>
        )}
      </button>
      {open && (
        <div className="dt-popover" role="dialog" aria-label={label}>
          <div className="dt-head">
            <button
              type="button"
              className="dt-nav"
              aria-label={tr("上个月")}
              onClick={() => setView(new Date(year, month - 1, 1))}
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <strong>
              {year}-{pad(month + 1)}
            </strong>
            <button
              type="button"
              className="dt-nav"
              aria-label={tr("下个月")}
              onClick={() => setView(new Date(year, month + 1, 1))}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
          <div className="dt-weekdays">
            {weekdays.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          <div className="dt-days">
            {cells.map((day, idx) => {
              if (day === null) return <span key={`e-${idx}`} />;
              const isSelected =
                parsed &&
                parsed.getFullYear() === year &&
                parsed.getMonth() === month &&
                parsed.getDate() === day;
              const isToday =
                today.getFullYear() === year &&
                today.getMonth() === month &&
                today.getDate() === day;
              return (
                <button
                  key={day}
                  type="button"
                  className={`dt-day${isSelected ? " selected" : ""}${isToday ? " today" : ""}`}
                  onClick={() => commitDay(day)}
                >
                  {day}
                </button>
              );
            })}
          </div>
          <div className="dt-time">
            <span>{tr("时间")}</span>
            <div className="dt-time-inputs">
              <input
                type="number"
                min={0}
                max={23}
                aria-label={tr("小时")}
                value={pad(hour)}
                onChange={(e) => applyTime(Number(e.target.value), minute)}
              />
              <b>:</b>
              <input
                type="number"
                min={0}
                max={59}
                aria-label={tr("分钟")}
                value={pad(minute)}
                onChange={(e) => applyTime(hour, Number(e.target.value))}
              />
            </div>
          </div>
          <div className="dt-actions">
            <button
              type="button"
              className="dt-link"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              {tr("清除")}
            </button>
            <div className="grow" />
            <button
              type="button"
              className="dt-link"
              onClick={() => {
                const now = new Date();
                setView(new Date(now.getFullYear(), now.getMonth(), 1));
                setHour(now.getHours());
                setMinute(now.getMinutes());
                onChange(toValue(now));
              }}
            >
              {tr("此刻")}
            </button>
            <button
              type="button"
              className="dt-confirm"
              onClick={() => setOpen(false)}
            >
              {tr("确定")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
