import { useEffect, useMemo, useRef, useState } from "react";
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { json } from "@codemirror/lang-json";
import type { JsonFragment } from "./jsonFragments";
import { ensureSyntaxTree } from "@codemirror/language";
import { Braces, Clock, Copy, Filter } from "lucide-react";
import { useFieldAction } from "./MessageActions";
import { tr } from "./i18n";
import { CopyButton, copyText } from "./CopyButton";
import { ContextMenu, type MenuTarget } from "./SubscriptionMenu";
import { ambiguousPath, jsonFieldAt, timestampPreview } from "./jsonField";

type FieldMenu = MenuTarget & {
  field?: NonNullable<ReturnType<typeof jsonFieldAt>>;
  fragment?: JsonFragment;
  selection: string;
  doc: EditorView["state"]["doc"];
};

// CodeMirror returns a caret boundary. Pick the character under the pointer,
// rejecting line padding, gutters and folded placeholders.
function pointerPosition(view: EditorView, event: MouseEvent) {
  if (
    !(event.target instanceof Element) ||
    !event.target.closest(".cm-line") ||
    event.target.closest(".cm-foldPlaceholder")
  )
    return;
  const { clientX: x, clientY: y } = event;
  const pos = view.posAtCoords({ x, y });
  if (pos === null) return;
  // WebKit's glyph box can be shorter than the line's clickable area.
  const halfLine = view.defaultLineHeight / 2;
  for (const index of [pos, pos - 1]) {
    if (index < 0 || index >= view.state.doc.length) continue;
    const box = view.coordsForChar(index);
    if (
      box &&
      box.left <= x &&
      x <= box.right &&
      Math.abs(y - (box.top + box.bottom) / 2) <= halfLine
    )
      return index;
  }
}

export function useJsonActions(
  enabled: boolean,
  preview: boolean,
  tell: (text: string) => void,
  inline: boolean,
  fragments?: JsonFragment[],
) {
  const filter = useFieldAction();
  const [menu, setMenu] = useState<FieldMenu>();
  const [time, setTime] = useState<{
    value: string;
    local: string;
    utc: string;
  }>();
  const pending = useRef<AbortController | null>(null);
  const timer = useRef<number | undefined>(undefined);
  function keepHint() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }
  function clear() {
    keepHint();
    setTime(undefined);
  }
  function leave() {
    // Count idle time, not travel time across the editor to the copy buttons.
    keepHint();
    timer.current = window.setTimeout(clear, 1200);
  }
  useEffect(
    () => () => {
      pending.current?.abort();
      keepHint();
    },
    [],
  );
  const { extension, contextMenu } = useMemo(() => {
    if (!enabled) return { extension: [] };
    // Parse only the active fragment. Arbitrary headers can corrupt the
    // whole-document syntax tree, including the ancestry of valid fields.
    let cached: { fragment: JsonFragment; state: EditorState } | undefined;
    function locate(view: EditorView, pos: number) {
      if (!fragments) return { state: view.state, pos, fragment: undefined };
      const fragment = fragments.find((f) => f.from <= pos && pos < f.to);
      if (!fragment) return;
      if (cached?.fragment !== fragment)
        cached = {
          fragment,
          state: EditorState.create({
            doc: view.state.sliceDoc(fragment.from, fragment.to),
            extensions: [json()],
          }),
        };
      return { state: cached.state, pos: pos - fragment.from, fragment };
    }
    function open(view: EditorView, pos: number, x: number, y: number) {
      pending.current?.abort();
      const { doc } = view.state;
      const hit = locate(view, pos);
      if (!hit) return false;
      const deadline = performance.now() + 3000;
      const resolve = (): boolean => {
        if (!view.contentDOM.isConnected || view.state.doc !== doc)
          return false;
        const field = jsonFieldAt(hit.state, hit.pos);
        if (field === null) {
          if (!pending.current || pending.current.signal.aborted) {
            const controller = (pending.current = new AbortController());
            const cancel = () => controller.abort();
            for (const event of ["pointerdown", "keydown", "scroll"])
              document.addEventListener(event, cancel, {
                capture: true,
                signal: controller.signal,
              });
            tell(tr("正在定位 JSON 字段…"));
          }
          if (performance.now() < deadline) {
            const { signal } = pending.current;
            window.setTimeout(() => {
              if (!signal.aborted) resolve();
            }, 0);
            return true;
          }
          tell(tr("JSON 字段定位超时，请重试"));
        }
        pending.current?.abort();
        if (!field) return field === null;
        const { from, to } = view.state.selection.main;
        setMenu({
          anchor: view.contentDOM,
          x,
          y,
          field,
          fragment: hit.fragment,
          doc: hit.state.doc,
          selection: view.state.sliceDoc(from, to),
        });
        return true;
      };
      return resolve();
    }
    function hint(view: EditorView, pos: number, hovering = false) {
      if (inline || !preview) return;
      const hit = locate(view, pos);
      if (!hit) return hovering ? leave() : clear();
      const { state } = hit;
      pos = hit.pos;
      const node = ensureSyntaxTree(state, pos + 1, 10)?.resolveInner(pos, 1);
      if (
        !node ||
        !["Number", "String"].includes(node.name) ||
        node.to - node.from > 80
      ) {
        if (hovering) leave();
        else clear();
        return;
      }
      const raw = state.sliceDoc(node.from, node.to);
      const value: string = node.name === "String" ? JSON.parse(raw) : raw;
      const next = timestampPreview(value);
      if (next) {
        keepHint();
        setTime((old) =>
          old?.value === value && old.local === next.local
            ? old
            : { value, ...next },
        );
      } else if (hovering) leave();
      else clear();
    }
    function contextMenu(event: MouseEvent, view: EditorView) {
      const pos = pointerPosition(view, event);
      const { clientX: x, clientY: y } = event;
      if (pos !== undefined && open(view, pos, x, y)) return;
      pending.current?.abort();
      const { from, to } = view.state.selection.main;
      if (from !== to) {
        setMenu({
          anchor: view.contentDOM,
          x,
          y,
          doc: view.state.doc,
          selection: view.state.sliceDoc(from, to),
        });
      } else setMenu(undefined);
    }
    const extension = [
      EditorView.domEventHandlers({
        keydown(event, view) {
          if (
            event.key === "ContextMenu" ||
            (event.shiftKey && event.key === "F10")
          ) {
            const pos = view.state.selection.main.from;
            const rect = view.coordsAtPos(pos);
            return !!rect && open(view, pos, rect.left, rect.bottom);
          }
        },
        mousemove(event, view) {
          if (inline || !preview || event.buttons) return;
          const pos = pointerPosition(view, event);
          if (pos !== undefined) hint(view, pos, true);
          else leave();
        },
      }),
      EditorView.updateListener.of((update) => {
        if (
          update.view.hasFocus &&
          (update.focusChanged || update.selectionSet)
        )
          hint(update.view, update.state.selection.main.head);
      }),
    ];
    return { extension, contextMenu };
  }, [enabled, preview, inline, fragments]);

  async function copy(value: string) {
    if (await copyText(value, tell)) tell(tr("已复制"));
  }
  const field = menu?.field;
  const converted = preview && field && timestampPreview(field.value);
  const items: React.ComponentProps<typeof ContextMenu>["items"] = [];
  if (menu) {
    if (field)
      items.push(
        [
          <Braces />,
          tr("复制 JSON 路径"),
          () => {
            if (ambiguousPath(menu.doc.toString(), field.properties))
              return tell(tr("路径包含重复键，无法唯一定位字段"));
            return copy(field.path);
          },
        ],
        [<Copy />, tr("复制字段值"), () => copy(field.value)],
      );
    const fragment = menu.fragment;
    if (fragment)
      items.push([
        <Braces />,
        tr("复制 JSON 片段") +
          (fragments && fragments.length > 1
            ? ` #${fragments.indexOf(fragment) + 1}`
            : ""),
        () => copy(fragment.raw),
      ]);
    if (menu.selection)
      items.push([<Copy />, tr("复制所选文本"), () => copy(menu.selection)]);
    if (converted)
      items.push(
        [<Clock />, tr("复制本地时间"), () => copy(converted.local)],
        [<Clock />, tr("复制 UTC 时间"), () => copy(converted.utc)],
      );
    if (filter && field)
      items.push([<Filter />, tr("按此字段筛选"), () => {
        if (ambiguousPath(menu.doc.toString(), field.properties))
          return tell(tr("路径包含重复键，无法唯一定位字段"));
        filter({
          fragmentIndex: fragment && fragments ? fragments.indexOf(fragment) : 0,
          path: field.path,
          value: menu.doc.sliceString(field.from, field.to),
        });
      }]);
  }
  return {
    extension,
    contextMenu,
    clear,
    leave,
    popup: menu && (
      <ContextMenu
        target={menu}
        label={
          menu.fragment && fragments && fragments.length > 1
            ? `#${fragments.indexOf(menu.fragment) + 1} ${field?.path}`
            : (field?.path ?? tr("复制所选文本"))
        }
        items={items}
        dismiss={() => setMenu(undefined)}
      />
    ),
    hint: preview && time && (
      <div
        className="timestamp-preview"
        aria-live="polite"
        onMouseEnter={keepHint}
        onMouseLeave={leave}
        onFocus={keepHint}
        onBlur={leave}
      >
        <strong>{tr("可能是时间戳")}</strong> <code>{time.value}</code>
        <div>
          {tr("本地")} <code>{time.local}</code>
          <CopyButton
            label={tr("复制本地时间")}
            text={time.local}
            tell={tell}
          />
        </div>
        <div>
          UTC <code>{time.utc}</code>
          <CopyButton label={tr("复制 UTC 时间")} text={time.utc} tell={tell} />
        </div>
      </div>
    ),
  };
}
