import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { Prec } from "@codemirror/state";
import {
  autocompletion,
  acceptCompletion,
  closeCompletion,
  completionKeymap,
  completionStatus,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { json } from "@codemirror/lang-json";
import { history, historyKeymap, defaultKeymap } from "@codemirror/commands";
import { syntaxHighlighting, HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { tr } from "./i18n";
import { builtinTemplateVariables } from "./payloadTemplate";
import type { Variables } from "./topicVariables";
import "./payloadTemplate.css";

export type EditorHandle = {
  insertText: (text: string) => void;
  focus: () => void;
};

function countPrecedingBackslashes(text: string, index: number) {
  let n = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) n++;
  return n;
}

function buildTemplateCompletion(
  context: CompletionContext,
  variables: Variables,
  clientId: string,
): CompletionResult | null {
  if (context.view?.composing) return null;
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  const match = /\$\{([^}\n]*)$/.exec(before);
  if (!match) return null;
  const startInLine = match.index;
  // Do not trigger on escaped \${...}.
  if (countBackslashes(before, startInLine) % 2 === 1) return null;

  const from = line.from + startInLine;
  const afterChar = context.state.doc.sliceString(context.pos, context.pos + 1);
  const to = afterChar === "}" ? context.pos + 1 : context.pos;
  const query = match[1].toLowerCase();

  const applyExpr = (
    view: EditorView,
    expr: string,
    replaceFrom: number,
    replaceTo: number,
    selectRange?: [string, string],
  ) => {
    const insert = expr;
    const anchor = selectRange
      ? replaceFrom + insert.indexOf(selectRange[0])
      : replaceFrom + insert.length;
    const head = selectRange
      ? replaceFrom + insert.indexOf(selectRange[1])
      : replaceFrom + insert.length;
    view.dispatch({
      changes: { from: replaceFrom, to: replaceTo, insert },
      selection:
        selectRange && anchor > replaceFrom && head > anchor
          ? { anchor, head }
          : { anchor: replaceFrom + insert.length },
    });
  };

  const userOptions: Completion[] = Object.entries(variables)
    .filter(([name]) => !query || name.toLowerCase().includes(query))
    .map(([name, val]) => ({
      label: `\${${name}}`,
      displayLabel: `\${${name}}`,
      type: "variable",
      detail: val.length > 24 ? val.slice(0, 24) + "…" : val,
      boost: 2,
      apply: (view, _completion, rFrom, rTo) =>
        applyExpr(view, `\${${name}}`, rFrom, rTo),
    }));

  const builtinOptions: Completion[] = builtinTemplateVariables
    .filter(
      (item) =>
        !query ||
        item.token.toLowerCase().includes(query) ||
        item.expr.toLowerCase().includes(query),
    )
    .map((item) => ({
      label: item.expr,
      displayLabel: item.expr,
      type: "function",
      detail:
        item.token === "$clientId" && clientId
          ? `${clientId}`
          : item.description(),
      boost: 1,
      apply: (view, _completion, rFrom, rTo) =>
        applyExpr(
          view,
          item.expr,
          rFrom,
          rTo,
          item.token === "$randomInt" ? ["20", ")"] : undefined,
        ),
    }));

  const options = [...userOptions, ...builtinOptions];
  if (!options.length) return null;

  return {
    from,
    to,
    options,
    filter: false,
  };
}

// Keep local alias clear for template completion helper.
const countBackslashes = countPrecedingBackslashes;

export const Editor = forwardRef<
  EditorHandle,
  {
    value: string;
    onChange: (s: string) => void;
    structured: boolean;
    focusOnMount?: boolean;
    templateEnabled?: boolean;
    variables?: Variables;
    clientId?: string;
  }
>(function Editor(
  {
    value,
    onChange,
    structured,
    focusOnMount,
    templateEnabled = false,
    variables = {},
    clientId = "",
  },
  ref,
) {
  const host = useRef<HTMLDivElement>(null),
    editor = useRef<EditorView | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const varsRef = useRef(variables);
  varsRef.current = variables;
  const clientRef = useRef(clientId);
  clientRef.current = clientId;
  const templateRef = useRef(templateEnabled);
  templateRef.current = templateEnabled;

  useImperativeHandle(ref, () => ({
    insertText(text: string) {
      const view = editor.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
      });
      view.focus();
    },
    focus() {
      editor.current?.focus();
    },
  }));

  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      doc: value,
      extensions: [
        lineNumbers(),
        history(),
        Prec.high(
          keymap.of([
            {
              key: "Tab",
              run: (v) =>
                completionStatus(v.state) === "active"
                  ? acceptCompletion(v)
                  : false,
            },
            {
              key: "Enter",
              run: (v) =>
                completionStatus(v.state) === "active"
                  ? acceptCompletion(v)
                  : false,
            },
            {
              key: "Escape",
              run: (v) =>
                completionStatus(v.state) === "active"
                  ? closeCompletion(v)
                  : false,
            },
            ...completionKeymap,
          ]),
        ),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        autocompletion({
          activateOnTyping: true,
          closeOnBlur: true,
          aboveCursor: true,
          interactionDelay: 0,
          override: [
            (ctx) => {
              if (!templateRef.current) return null;
              return buildTemplateCompletion(
                ctx,
                varsRef.current,
                clientRef.current,
              );
            },
          ],
        }),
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
          if (
            u.docChanged &&
            templateRef.current &&
            !u.view.composing &&
            u.state.selection.main.empty
          ) {
            const pos = u.state.selection.main.head;
            const before = u.state.doc.sliceString(Math.max(0, pos - 2), pos);
            if (before === "${") {
              const line = u.state.doc.lineAt(pos);
              const inLine = pos - 2 - line.from;
              if (countPrecedingBackslashes(line.text, inLine) % 2 === 0) {
                startCompletion(u.view);
              }
            }
          }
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
});
