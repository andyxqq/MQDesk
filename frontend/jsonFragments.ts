import type { BinaryFrame } from "./payload";
import { readJsonPath } from "./jsonPath";

export type JsonFragment = {
  raw: string;
  from: number;
  to: number;
  byteFrom: number;
  byteTo: number;
};

// Scan ASCII delimiters before decoding binary frames. A damaged byte inside
// JSON must never become a replacement character in a copied field.
export function jsonFragments(
  text: string,
  binary?: BinaryFrame,
): JsonFragment[] | null {
  const source = binary?.source ?? text;
  const bytes = binary?.bytes;
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const strict = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const encoder = new TextEncoder();
  const fragments: JsonFragment[] = [];
  let previous = 0,
    chars = 0,
    offset = 0;
  // Bound retries when a protocol header itself contains an opening bracket.
  let budget = source.length * 4;
  let attempts = 0;
  // A quoted key or array value establishes a JSON container. On failure,
  // never reinterpret its children or quoted text as independent roots.
  const container =
    /(?:\{\s*"(?:[^"\\]|\\.)*"\s*:|\[\s*(?:[\[{"\d-]|true|false|null))/y;
  for (let start = 0; start < source.length; start++) {
    if (source[start] !== "{" && source[start] !== "[") continue;
    container.lastIndex = start;
    const structured = container.test(source);
    const stack: string[] = [];
    let quoted = false;
    for (let i = start; i < source.length; i++) {
      if (--budget < 0 || stack.length > 64) return null;
      const ch = source[i];
      if (quoted) {
        if (ch === "\\") i++;
        else if (ch === '"') quoted = false;
      } else if (ch === '"') quoted = true;
      else if (ch === "{" || ch === "[") stack.push(ch === "{" ? "}" : "]");
      else if (ch === "}" || ch === "]") {
        if (stack.pop() !== ch) {
          if (structured) return fragments;
          break;
        }
        if (stack.length) continue;
        // Bound exception overhead on streams of short invalid candidates.
        if (++attempts > 2048) return null;
        const end = i + 1;
        let raw: string;
        try {
          raw = bytes
            ? strict.decode(bytes.subarray(start, end))
            : source.slice(start, end);
          JSON.parse(raw);
        } catch {
          if (structured) start = i;
          break;
        }
        if (fragments.length >= 1024) return null;
        const gap = bytes
          ? decoder.decode(bytes.subarray(previous, start))
          : source.slice(previous, start);
        const from = chars + gap.length;
        const byteFrom = bytes ? start : offset + encoder.encode(gap).length;
        offset = bytes ? end : byteFrom + encoder.encode(raw).length;
        chars = from + raw.length;
        fragments.push({ raw, from, to: chars, byteFrom, byteTo: offset });
        previous = end;
        start = i;
        break;
      }
    }
    if (structured && stack.length) break;
  }
  return fragments;
}

export function readFragmentPath(
  fragments: JsonFragment[],
  fragmentIndex: number,
  path: string,
) {
  const fragment = fragments[fragmentIndex];
  if (!fragment) return { status: "missing" } as const;
  return readJsonPath(JSON.parse(fragment.raw), path);
}
