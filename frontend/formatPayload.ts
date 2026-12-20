import { tr } from "./i18n";

function pretty(text: string): string | undefined {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return undefined;
  }
}

export function formatPayload(text: string, tolerant: boolean) {
  const full = pretty(text);
  if (full !== undefined) return { body: full, warning: "" };
  if (!tolerant)
    return { body: text, warning: tr("JSON 格式有误，请检查括号和引号") };

  const parts: string[] = [];
  const stack: string[] = [];
  let start = 0, copied = 0, quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === "\\") i++;
      else if (ch === '"') quoted = false;
    } else if (ch === "{" || ch === "[") {
      if (!stack.length) start = i;
      stack.push(ch === "{" ? "}" : "]");
    } else if (stack.length && ch === '"') {
      quoted = true;
    } else if (stack.length && (ch === "}" || ch === "]")) {
      if (stack.pop() !== ch) {
        stack.length = 0;
        continue;
      }
      if (stack.length) continue;
      const fragment = pretty(text.slice(start, i + 1));
      if (fragment !== undefined) {
        parts.push(text.slice(copied, start), fragment);
        copied = i + 1;
      }
    }
  }
  const count = parts.length / 2;
  return {
    body: parts.join("") + text.slice(copied),
    warning: count
      ? tr("JSON 格式有误，已格式化 {{count}} 个 JSON 片段", { count })
      : tr("JSON 格式有误，未找到有效的 JSON 内容"),
  };
}
