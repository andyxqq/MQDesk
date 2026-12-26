import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Compartment, EditorState } from "@codemirror/state";
import { Decoration, EditorView, lineNumbers } from "@codemirror/view";
import { foldGutter, unfoldAll } from "@codemirror/language";
import { json } from "@codemirror/lang-json";
import { Braces, ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { jsonColors } from "./Editor";
import { tr } from "./i18n";
import { CopyButton } from "./MessageList";
import { formatPayload } from "./formatPayload";
import { displayPayload, views, viewLabel, type View } from "./payload";
import type { Message } from "./desktop";
import type { MessageSearch } from "./useMessageSearch";
import { ranges, type Range } from "./searchRanges";

function PayloadCode({
  body,
  structured,
  hits,
  current,
}: {
  body: string;
  structured: boolean;
  hits: Range[];
  current: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const highlights = useMemo(() => new Compartment(), []);
  useLayoutEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      doc: body,
      extensions: [
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.contentAttributes.of({
          tabindex: "0",
          "aria-label": tr("消息内容"),
        }),
        EditorView.lineWrapping,
        lineNumbers(),
        highlights.of([]),
        structured ? [json(), jsonColors, foldGutter()] : [],
      ],
    });
    editor.current = view;
    return () => {
      editor.current = null;
      view.destroy();
    };
  }, [body, structured, highlights]);
  useLayoutEffect(() => {
    const view = editor.current!;
    const marks = hits.map(([from, to], i) =>
      Decoration.mark({
        class: i === current ? "payload-hit current-hit" : "payload-hit",
      }).range(from, to),
    );
    const focus = hits[current];
    if (focus) unfoldAll(view);
    view.dispatch({
      effects: [
        highlights.reconfigure(
          EditorView.decorations.of(Decoration.set(marks)),
        ),
        ...(focus
          ? [EditorView.scrollIntoView(focus[0], { y: "center" })]
          : []),
      ],
    });
  }, [body, structured, hits, current, highlights]);
  return <div className="payload-code" ref={host} />;
}

export function PayloadInspector({
  m,
  initialView,
  tolerant,
  matcher,
  tell,
}: {
  m: Message;
  initialView: View;
  tolerant: boolean;
  matcher?: MessageSearch;
  tell: (text: string) => void;
}) {
  const [view, setView] = useState(initialView);
  const [pretty, setPretty] = useState(true);
  const [query, setQuery] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const text = useMemo(() => displayPayload(m, view), [m, view]);
  const formatted = useMemo(
    () =>
      view === "Text" || view === "GBK"
        ? formatPayload(text, tolerant)
        : undefined,
    [view, text, tolerant],
  );
  const body = useMemo(
    () => (pretty && formatted ? formatted.body : text).replace(/\r\n?/g, "\n"),
    [pretty, formatted, text],
  );
  const [result, setResult] = useState<{
    body: string;
    matcher: MessageSearch;
    hits: Range[];
  }>();
  useLayoutEffect(() => {
    if (query || !matcher?.query || !matcher.asyncSearch) return;
    let active = true;
    matcher.highlight(body, (hits) => {
      if (active) setResult({ body, matcher, hits });
    });
    return () => {
      active = false;
    };
  }, [matcher, body, query]);
  const hits = useMemo(() => {
    if (query)
      return ranges(
        body,
        new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
      );
    if (matcher?.asyncSearch)
      return result?.matcher === matcher && result.body === body
        ? result.hits
        : [];
    return matcher?.literalHits(body) ?? [];
  }, [body, matcher, query, result]);
  const current = query && hits.length ? index % hits.length : -1;
  function move(step: number) {
    if (hits.length) setIndex((current + step + hits.length) % hits.length);
  }
  return (
    <>
      <div className="inspect-tools">
        <select
          aria-label={tr("显示格式")}
          value={view}
          onChange={(e) => {
            setView(e.target.value as View);
            setIndex(0);
          }}
        >
          {views.map((v) => (
            <option key={v} value={v}>
              {viewLabel(v)}
            </option>
          ))}
        </select>
        <button
          className="icon"
          title={tr("格式化")}
          aria-label={tr("格式化")}
          disabled={!formatted}
          aria-pressed={!!formatted && pretty}
          onClick={() => {
            setPretty(!pretty);
            setIndex(0);
          }}
        >
          <Braces />
        </button>
        <button
          className="icon"
          title={tr("搜索消息内容")}
          aria-label={tr("搜索消息内容")}
          aria-expanded={query !== null}
          onClick={() => setQuery(query === null ? "" : null)}
        >
          <Search />
        </button>
        <div className="grow" />
        <CopyButton label={tr("复制内容")} text={text} tell={tell} />
        <div className="inspect-copy-all">
          <CopyButton
            label={tr("复制全部")}
            text={m.topic + "\n" + text}
            tell={tell}
          />
        </div>
      </div>
      {query !== null && (
        <div className="inspect-search">
          <input
            autoFocus
            type="search"
            aria-label={tr("搜索消息内容")}
            placeholder={tr("搜索消息内容")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setQuery(null);
              }
              if (e.key === "Enter") move(e.shiftKey ? -1 : 1);
            }}
          />
          {query && (
            <small aria-live="polite">
              {current + 1}/{hits.length}
              {hits.length === 500 ? "+" : ""}
            </small>
          )}
          <button
            className="icon"
            disabled={current < 0}
            title={tr("上一处")}
            onClick={() => move(-1)}
          >
            <ChevronUp />
          </button>
          <button
            className="icon"
            disabled={current < 0}
            title={tr("下一处")}
            onClick={() => move(1)}
          >
            <ChevronDown />
          </button>
          <button
            className="icon"
            title={tr("关闭搜索")}
            onClick={() => setQuery(null)}
          >
            <X />
          </button>
        </div>
      )}
      {pretty && formatted?.warning && /[\[{]/.test(text) && (
        <small className="inspect-warning">{formatted.warning}</small>
      )}
      <PayloadCode
        body={body}
        structured={!!formatted}
        hits={hits}
        current={current}
      />
    </>
  );
}
