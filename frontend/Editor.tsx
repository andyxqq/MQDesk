import { useRef, useEffect, useState } from "react";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { json } from "@codemirror/lang-json";
import { history, historyKeymap, defaultKeymap } from "@codemirror/commands";
import { syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { tr } from "./i18n";

export function Editor({
  value,
  onChange,
  structured,
  focusOnMount,
}: {
  value: string;
  onChange: (s: string) => void;
  structured: boolean;
  focusOnMount?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null),
    editor = useRef<EditorView | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      doc: value,
      extensions: [
        lineNumbers(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": tr("消息内容") }),
        structured ? json() : [],
        syntaxHighlighting(
          HighlightStyle.define([
            { tag: tags.propertyName, color: "var(--json-key, #245ac5)" },
            { tag: tags.string, color: "var(--json-string, #037b62)" },
            {
              tag: [tags.bool, tags.number],
              color: "var(--json-literal, #b44b12)",
            },
          ]),
        ),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) change.current(u.state.doc.toString());
        }),
      ],
    });
    editor.current = view;
    if (focusOnMount) view.focus();
    return () => view.destroy();
  }, [structured]);
  useEffect(() => {
    const v = editor.current!;
    if (v.state.doc.toString() !== value)
      v.dispatch({
        changes: { from: 0, to: v.state.doc.length, insert: value },
      });
  }, [value]);
  return <div className="editor" ref={host} />;
}
