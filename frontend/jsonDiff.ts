import { json } from "@codemirror/lang-json";
import { parseJsonPath, propertyPath } from "./jsonPath";

export const compareTextLimit = 256 * 1024;
const parser = json().language.parser;
const overBudget = Symbol();

type Node = ReturnType<typeof parser.parse>["topNode"];
type Part = string | number;
type DiffRow = {
  path: string;
  kind: "added" | "removed" | "changed" | "same";
  before?: string;
  after?: string;
};

function children(doc: string, node?: Node) {
  const values = new Map<Part, Node>();
  for (let child = node?.firstChild; child; child = child.nextSibling) {
    if (child.name === "Property") {
      const key = child.firstChild!;
      values.set(JSON.parse(doc.slice(key.from, key.to)), child.lastChild!);
    } else if (node?.name === "Array" && !["[", "]", ","].includes(child.name)) {
      values.set(values.size, child);
    }
  }
  return values;
}

function decimal(raw: string) {
  const [, sign, integer, fraction = "", exponent = "0"] = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw)!;
  const digits = (integer + fraction).replace(/^0+/, "");
  if (!digits) return "0";
  const significant = digits.replace(/0+$/, "");
  return `${sign}${significant}e${BigInt(exponent) + BigInt(digits.length - significant.length - fraction.length)}`;
}

export function diffJson(before: string, after: string, ignored: readonly string[] = []) {
  if (before.length + after.length > compareTextLimit) return { mode: "limit" } as const;
  try {
    JSON.parse(before);
    JSON.parse(after);
  } catch {
    return { mode: "raw" } as const;
  }
  const paths = ignored.flatMap(path => {
    const parts = parseJsonPath(path);
    return parts ? [parts] : [];
  });
  const rows: DiffRow[] = [];
  let remaining = compareTextLimit;
  let nodes = 3000;
  function visit(left: Node | undefined, right: Node | undefined, path: string, ignores: Part[][], depth: number) {
    if (ignores.some(parts => !parts.length)) return;
    if (--nodes < 0 || depth > 64) throw overBudget;
    const type = left?.name ?? right?.name;
    if ((!left || !right || left.name === right.name) && (type === "Object" || type === "Array")) {
      const oldChildren = children(before, left);
      const newChildren = children(after, right);
      const keys = [...new Set([...oldChildren.keys(), ...newChildren.keys()])];
      if (keys.length) {
        for (const key of keys) {
          const next = path + (typeof key === "number" ? `[${key}]` : propertyPath(key));
          visit(oldChildren.get(key), newChildren.get(key), next, ignores.filter(parts => parts[0] === key).map(parts => parts.slice(1)), depth + 1);
        }
        return;
      }
    }
    const oldValue = left && before.slice(left.from, left.to);
    const newValue = right && after.slice(right.from, right.to);
    remaining -= path.length + (oldValue?.length ?? 0) + (newValue?.length ?? 0);
    if (remaining < 0) throw overBudget;
    const same = left && right && (oldValue === newValue || (left.name === right.name && (
      type === "Object" || type === "Array" ||
      (type === "Number" ? decimal(oldValue!) === decimal(newValue!) : JSON.parse(oldValue!) === JSON.parse(newValue!))
    )));
    rows.push({ path, before: oldValue, after: newValue, kind: !left ? "added" : !right ? "removed" : same ? "same" : "changed" });
  }
  try {
    visit(parser.parse(before).topNode.firstChild!, parser.parse(after).topNode.firstChild!, "$", paths, 0);
    return { mode: "json", rows } as const;
  } catch (error) {
    if (error !== overBudget) throw error;
    return { mode: "limit" } as const;
  }
}
