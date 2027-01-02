import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { propertyPath } from "./jsonPath";

// Only call for validated JSON. null means parsing needs another time slice,
// undefined means the pointer missed a field.
export function jsonFieldAt(state: EditorState, pos: number) {
  if (pos < 0 || pos >= state.doc.length) return;
  const tree = ensureSyntaxTree(
    state,
    Math.min(pos + 128, state.doc.length),
    8,
  );
  if (!tree) return null;
  let node = tree.resolveInner(pos, 1);
  if (!node || node.to <= pos) return;
  if (node.name === "PropertyName") {
    node = node.parent!.lastChild!;
  } else if (/[\[\]{}]/.test(node.name)) {
    node = node.parent!;
  } else if (!["String", "Number", "True", "False", "Null"].includes(node.name))
    return;
  // A partial tree can end inside a property or container. Never copy its prefix.
  if (node.type.isError || node.lastChild?.type.isError || node.name === ":") {
    if (tree.length >= state.doc.length) return;
    ensureSyntaxTree(state, Math.min(state.doc.length, tree.length + 32768), 8);
    return null;
  }
  const { from, to, name } = node;
  const segments: string[] = [];
  const properties = new Map<number, string>();
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.name === "Property") {
      const key = parent.firstChild!;
      const name: string = JSON.parse(state.sliceDoc(key.from, key.to));
      properties.set(parent.parent!.from, name);
      segments.push(propertyPath(name));
    } else if (parent.name === "Array") {
      let index = 0;
      for (let prev = node.prevSibling; prev; prev = prev.prevSibling)
        if (prev.name === ",") index++;
      segments.push(`[${index}]`);
    }
    node = parent;
  }
  const raw = state.sliceDoc(from, to);
  const value: string = name === "String" ? JSON.parse(raw) : raw;
  return {
    from,
    to,
    path: "$" + segments.reverse().join(""),
    value,
    properties,
  };
}

// Check only when copying a path. Later siblings may be outside CodeMirror's
// parsed viewport. Match object boundaries and quoted keys in validated JSON.
export function ambiguousPath(
  doc: string,
  properties: ReadonlyMap<number, string>,
) {
  if (!properties.size) return false;
  const objects: number[] = [];
  const seen = new Set<number>();
  const tokens = /[{}]|"(?:[^"\\]|\\.)*"(\s*:)?/g;
  for (const start of properties.keys()) tokens.lastIndex = start; // outermost object
  for (let m; (m = tokens.exec(doc));) {
    if (m[0] === "{") objects.push(m.index);
    else if (m[0] === "}") {
      objects.pop();
      if (!objects.length) break;
    } else if (m[1]) {
      const object = objects[objects.length - 1];
      const target = properties.get(object);
      if (target === undefined) continue;
      const raw = m[0].slice(0, -m[1].length);
      if (JSON.parse(raw) !== target) continue;
      if (seen.has(object)) return true;
      seen.add(object);
    }
  }
  return false;
}

export function timestampPreview(value: string) {
  if (!/^\d{10}(?:\d{3})?$/.test(value)) return;
  const date = new Date(Number(value) * (value.length === 10 ? 1000 : 1));
  const offset = -date.getTimezoneOffset();
  const local = new Date(date.getTime() + offset * 60000)
    .toISOString()
    .slice(0, -1);
  const pad = (n: number) => String(n).padStart(2, "0");
  const zone = `${offset < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
  return { local: local + zone, utc: date.toISOString() };
}
