import type { BinaryFrame } from "./payload";
import { tr } from "./i18n";
import { jsonFragments, type JsonFragment } from "./jsonFragments";

// Bound the displayed text, including all fragments in tolerant mode.
const maxLength = 2 * 1024 * 1024;
const maxDepth = 64;

// undefined = invalid JSON, null = valid but too expensive to format.
function pretty(text: string, extra: number): string | null | undefined {
  try {
    JSON.parse(text);
  } catch {
    return undefined;
  }
  if (extra < 0) return null;
  try {
    // Change only whitespace. Re-serializing would round long integers and
    // rewrite numeric literals, escaped strings and property order.
    let depth = 0;
    const newline = () => {
      extra -= 1 + 2 * depth;
      if (depth > maxDepth || extra < 0) throw new RangeError();
      return "\n" + "  ".repeat(depth);
    };
    return text.replace(
      /"(?:[^"\\]|\\.)*"|\{\s*\}|\[\s*\]|\s+|[{}\[\],:]/g,
      (token) => {
        switch (token[0]) {
          case '"':
            return token;
          case "{":
          case "[":
            if (depth >= maxDepth) throw new RangeError();
            if (token.length > 1) return token[0] + token[token.length - 1];
            depth++;
            return token + newline();
          case "}":
          case "]":
            depth--;
            return newline() + token;
          case ",":
            return token + newline();
          case ":":
            if (--extra < 0) throw new RangeError();
            return ": ";
          default:
            extra += token.length;
            return "";
        }
      },
    );
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

export function formatPayload(
  text: string,
  tolerant: boolean,
  binary?: BinaryFrame,
) {
  const limited = (valid: boolean) => ({
    body: text,
    valid,
    limited: true,
    warning: tr("内容过长或嵌套过深，已保留原文"),
  });
  let extra = maxLength - text.length;
  const full = binary ? undefined : pretty(text, extra);
  if (full === null) return limited(true);
  if (full !== undefined)
    return { body: full, valid: true, limited: false, warning: "" };
  if (extra < 0) return limited(false);
  if (!tolerant)
    return {
      body: text,
      valid: false,
      limited: false,
      warning: tr("JSON 格式有误，请检查括号和引号"),
    };

  const fragments = jsonFragments(text, binary);
  if (!fragments) return limited(false);
  const parts: string[] = [];
  const formatted: JsonFragment[] = [];
  let copied = 0,
    length = 0;
  for (const fragment of fragments) {
    const body = pretty(fragment.raw, extra);
    if (body == null) return limited(false);
    const gap = text.slice(copied, fragment.from);
    const from = length + gap.length;
    length = from + body.length;
    formatted.push({ ...fragment, from, to: length });
    parts.push(gap, body);
    extra -= body.length - fragment.raw.length;
    copied = fragment.to;
  }
  const count = fragments.length;
  return {
    body: parts.join("") + text.slice(copied),
    valid: false,
    limited: false,
    fragments,
    formatted,
    warning: count
      ? tr("JSON 格式有误，已格式化 {{count}} 个 JSON 片段", { count })
      : tr("JSON 格式有误，未找到有效的 JSON 内容"),
  };
}

// Editor offsets use LF, fragment copies retain the original line endings.
export function inspectPayload(
  text: string,
  tolerant: boolean,
  pretty: boolean,
  binary?: BinaryFrame,
) {
  const result = formatPayload(text, tolerant, binary);
  const display = pretty ? result.body : text;
  const body = display.replace(/\r\n?/g, "\n");
  const ranges =
    "formatted" in result
      ? pretty
        ? result.formatted
        : result.fragments
      : undefined;
  let removed = 0,
    previous = 0;
  const fragments = ranges?.length
    ? ranges.map((fragment) => {
        removed +=
          display.slice(previous, fragment.from).match(/\r\n/g)?.length ?? 0;
        const from = fragment.from - removed;
        removed +=
          display.slice(fragment.from, fragment.to).match(/\r\n/g)?.length ?? 0;
        previous = fragment.to;
        return { ...fragment, from, to: fragment.to - removed };
      })
    : undefined;
  return {
    body,
    fragments,
    valid: result.valid || !!fragments,
    limited: result.limited,
    warning: fragments ? "" : result.warning,
  };
}
