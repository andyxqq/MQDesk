import { FieldSource } from "./MessageActions";
import { useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Compartment, EditorState } from "@codemirror/state";
import { Decoration, EditorView, lineNumbers } from "@codemirror/view";
import { foldGutter, unfoldAll } from "@codemirror/language";
import { json } from "@codemirror/lang-json";
import { Braces, Clock, ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useJsonActions } from "./useJsonActions";
import { jsonColors } from "./Editor";
import { tr } from "./i18n";
import { CopyButton } from "./CopyButton";
import type { JsonFragment } from "./jsonFragments";
import { inspectPayload } from "./formatPayload";
import {
  detailPayload,
  messageSize,
  views,
  viewLabel,
  type View,
} from "./payload";
import type { Message } from "./desktop";
import type { MessageSearch } from "./useMessageSearch";
import { ranges, type Range } from "./searchRanges";

export function PayloadCode({
  inline = false,
  body,
  structured,
  fields,
  fragments,
  preview,
  tell,
  hits,
  current,
}: {
  inline?: boolean;
  body: string;
  structured: boolean;
  fields: boolean;
  fragments?: JsonFragment[];
  preview: boolean;
  tell: (text: string) => void;
  hits: Range[];
  current: number;
}) {
  const actions = useJsonActions(fields, preview, tell, inline, fragments);
  const interactions = useMemo(() => new Compartment(), []);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const highlights = useMemo(() => new Compartment(), []);
  useLayoutEffect(() => {
    const muted = Decoration.mark({ class: "payload-extra" });
    const gaps = [];
    if (fragments) {
      let start = 0;
      for (const { from, to } of fragments) {
        if (start < from) gaps.push(muted.range(start, from));
        start = to;
      }
      if (start < body.length) gaps.push(muted.range(start, body.length));
    }
    const view = new EditorView({
      parent: host.current!,
      doc: body,
      extensions: [
        EditorState.readOnly.of(true),
        EditorView.editable.of(fields),
        interactions.of([]),
        EditorView.contentAttributes.of({
          tabindex: "0",
          "aria-label": tr("消息内容"),
        }),
        EditorView.lineWrapping,
        inline ? [] : lineNumbers(),
        highlights.of([]),
        EditorView.decorations.of(Decoration.set(gaps)),
        structured ? [json(), jsonColors, inline ? [] : foldGutter()] : [],
      ],
    });
    editor.current = view;
    return () => {
      editor.current = null;
      view.destroy();
    };
  }, [body, structured, fields, highlights, interactions, inline, fragments]);
  useLayoutEffect(() => {
    editor.current!.dispatch({
      effects: interactions.reconfigure(actions.extension),
    });
    actions.clear();
  }, [body, structured, actions.extension, interactions]);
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
  }, [body, structured, hits, current, highlights, fields, fragments]);
  return (
    <div
      className={inline ? "inline-json" : "payload-code"}
      onMouseLeave={actions.leave}
      onKeyDown={(e) => {
        if (e.key === "Escape" && actions.hint && !actions.popup) {
          e.preventDefault();
          actions.clear();
        }
      }}
    >
      <div
        className="payload-editor"
        ref={host}
        onContextMenuCapture={
          fields
            ? (event) => {
                // Cancel WebKit's text menu even on padding, punctuation and gutters.
                event.preventDefault();
                if (editor.current)
                  actions.contextMenu?.(event.nativeEvent, editor.current);
              }
            : undefined
        }
      />
      {actions.hint}
      {actions.popup}
    </div>
  );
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
  const source = useContext(FieldSource);
  const [view, setView] = useState(initialView);
  const [preview, setPreview] = useState(
    () => localStorage.getItem("mqdesk.timestampPreview") !== "off",
  );
  const [pretty, setPretty] = useState(true);
  const [query, setQuery] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const { text, binary } = useMemo(() => detailPayload(m, view), [m, view]);
  const formatted = useMemo(
    () =>
      view === "Text" || view === "GBK"
        ? inspectPayload(text, tolerant, pretty, binary)
        : undefined,
    [view, text, tolerant, pretty, binary],
  );
  const fields = !!formatted?.valid && (!m.binary || view === "Text");
  const body = formatted?.body ?? text.replace(/\r\n?/g, "\n");
  const fragments = fields ? formatted?.fragments : undefined;
  // GBK display characters cannot be mapped back by UTF-8 re-encoding.
  const prefix = fragments && view === "Text" ? fragments[0].byteFrom : 0;
  const suffix =
    fragments && view === "Text"
      ? (binary?.bytes.length ?? messageSize(m)) -
        fragments[fragments.length - 1].byteTo
      : 0;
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
          disabled={!formatted || formatted.limited}
          aria-pressed={!!formatted && !formatted.limited && pretty}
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
        {fields && (
          <button
            className="icon"
            title={tr("时间戳预览")}
            aria-label={tr("时间戳预览")}
            aria-pressed={preview}
            onClick={() => {
              localStorage.setItem(
                "mqdesk.timestampPreview",
                preview ? "off" : "on",
              );
              setPreview(!preview);
            }}
          >
            <Clock />
          </button>
        )}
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
      {formatted?.warning &&
        (formatted.limited || (pretty && /[\[{]/.test(text))) && (
          <small className="inspect-warning">{formatted.warning}</small>
        )}
      {fragments && (
        <small className="inspect-fragments">
          {tr("已识别 {{count}} 个 JSON 片段", { count: fragments.length })}
          {prefix > 0 && " · " + tr("前缀 {{size}} B", { size: prefix })}
          {suffix > 0 && " · " + tr("后缀 {{size}} B", { size: suffix })}
        </small>
      )}
      <FieldSource.Provider value={view === "Text" ? source : null}>
        <PayloadCode
          fragments={fragments}
          body={body}
          structured={!!formatted}
          fields={fields}
          preview={preview}
          tell={tell}
          hits={hits}
          current={current}
        />
      </FieldSource.Provider>
    </>
  );
}
