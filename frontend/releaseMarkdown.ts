export type TableAlign = "left" | "center" | "right" | null;

export type MarkdownInline =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "strong"; children: MarkdownInline[] }
  | { type: "em"; children: MarkdownInline[] }
  | { type: "del"; children: MarkdownInline[] }
  | { type: "link"; href: string; children: MarkdownInline[] }
  | { type: "break" };

export type MarkdownListItem = {
  blocks: MarkdownBlock[];
};

export type MarkdownBlock =
  | { type: "heading"; depth: 1 | 2 | 3 | 4 | 5 | 6; children: MarkdownInline[] }
  | { type: "paragraph"; children: MarkdownInline[] }
  | { type: "code"; lang: string; value: string }
  | { type: "blockquote"; blocks: MarkdownBlock[] }
  | { type: "hr" }
  | { type: "list"; ordered: boolean; start: number; items: MarkdownListItem[] }
  | {
      type: "table";
      align: TableAlign[];
      header: MarkdownInline[][];
      rows: MarkdownInline[][][];
    };

export function safeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      !parsed.host ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

const HEADING_RE = /^( {0,3})(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HR_RE = /^ {0,3}(?:(\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/;
const LIST_ITEM_RE = /^( *)([-*+]|(\d{1,9})[.)])[ \t]+(.*)$/;
const BLOCKQUOTE_RE = /^ {0,3}> ?(.*)$/;
const TABLE_ALIGN_RE = /^:?-{1,}:?$/;
const ESCAPE_RE = /^\\([\\`*_{}[\]()#+\-.!~|<>])/;
const AUTOLINK_RE = /^<(https?:\/\/[^\s<>]+)>/i;
const BARE_URL_RE = /^https?:\/\/[^\s<>]+/i;
const WORD_CHAR_RE = /[\p{L}\p{N}]/u;

function countIndent(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === " ") n += 1;
    else if (ch === "\t") n += 2;
    else break;
  }
  return n;
}

function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) {
    let backslashes = 0;
    for (let i = s.length - 2; i >= 0 && s[i] === "\\"; i--) backslashes++;
    if (backslashes % 2 === 0) s = s.slice(0, -1);
  }
  const cells: string[] = [];
  let buf = "";
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\\" && i + 1 < s.length && (s[i + 1] === "|" || s[i + 1] === "\\")) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      let ticks = 0;
      while (i + ticks < s.length && s[i + ticks] === "`") ticks++;
      const marker = "`".repeat(ticks);
      const end = s.indexOf(marker, i + ticks);
      if (end !== -1) {
        buf += s.slice(i, end + ticks);
        i = end + ticks;
        continue;
      }
      buf += marker;
      i += ticks;
      continue;
    }
    if (ch === "|") {
      cells.push(buf.trim());
      buf = "";
      i += 1;
      continue;
    }
    buf += ch;
    i += 1;
  }
  cells.push(buf.trim());
  return cells;
}

function parseTableDelimiter(line: string): TableAlign[] | null {
  if (!line.includes("|") && !line.includes("-")) return null;
  const trimmed = line.trim();
  if (!/^\|?[\s:|\-]+\|?$/.test(trimmed)) return null;
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return null;
  const aligns: TableAlign[] = [];
  for (const cell of cells) {
    if (!TABLE_ALIGN_RE.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) aligns.push("center");
    else if (right) aligns.push("right");
    else if (left) aligns.push("left");
    else aligns.push(null);
  }
  return aligns;
}

function isTableStart(lines: string[], index: number): boolean {
  if (index + 1 >= lines.length) return false;
  const header = lines[index];
  if (!header.includes("|")) return false;
  const align = parseTableDelimiter(lines[index + 1]);
  if (!align) return false;
  return splitTableRow(header).length === align.length;
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index];
  if (!line.trim()) return true;
  if (FENCE_RE.test(line)) return true;
  if (HEADING_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (LIST_ITEM_RE.test(line)) return true;
  if (isTableStart(lines, index)) return true;
  return false;
}

function normalizeCellCount(cells: string[], count: number): string[] {
  if (cells.length === count) return cells;
  if (cells.length > count) return cells.slice(0, count);
  return [...cells, ...Array<string>(count - cells.length).fill("")];
}

function parseLinkDestination(
  text: string,
  start: number,
): { url: string; end: number } | null {
  if (text[start] !== "(") return null;
  let i = start + 1;
  while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
  if (i >= text.length) return null;

  let raw = "";
  if (text[i] === "<") {
    const close = text.indexOf(">", i + 1);
    if (close === -1) return null;
    raw = text.slice(i + 1, close);
    i = close + 1;
  } else {
    let depth = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === "\\" && i + 1 < text.length) {
        raw += text[i + 1];
        i += 2;
        continue;
      }
      if (ch === "(") {
        depth += 1;
        raw += ch;
        i += 1;
        continue;
      }
      if (ch === ")") {
        if (depth === 0) break;
        depth -= 1;
        raw += ch;
        i += 1;
        continue;
      }
      if (/\s/.test(ch)) break;
      raw += ch;
      i += 1;
    }
  }

  while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
  if (text[i] === '"' || text[i] === "'") {
    const quote = text[i];
    i += 1;
    while (i < text.length && text[i] !== quote) {
      if (text[i] === "\\" && i + 1 < text.length) i += 2;
      else i += 1;
    }
    if (i >= text.length) return null;
    i += 1;
    while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
  }
  if (text[i] !== ")") return null;
  return { url: raw, end: i + 1 };
}

function findClosingBracket(text: string, openIndex: number): number {
  let depth = 1;
  let i = openIndex + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === "`") {
      let ticks = 0;
      while (i + ticks < text.length && text[i + ticks] === "`") ticks++;
      const marker = "`".repeat(ticks);
      const end = text.indexOf(marker, i + ticks);
      if (end !== -1) {
        i = end + ticks;
        continue;
      }
      i += ticks;
      continue;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function findClosingDelimiter(
  text: string,
  from: number,
  marker: string,
  wordBoundary = false,
): number {
  let i = from;
  while (i <= text.length - marker.length) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }
    if (ch === "`" && marker[0] !== "`") {
      let ticks = 0;
      while (i + ticks < text.length && text[i + ticks] === "`") ticks++;
      const codeMarker = "`".repeat(ticks);
      const end = text.indexOf(codeMarker, i + ticks);
      if (end !== -1) {
        i = end + ticks;
        continue;
      }
      i += ticks;
      continue;
    }
    if (text.startsWith(marker, i)) {
      const prev = i > 0 ? text[i - 1] : "";
      const next = text[i + marker.length] ?? "";
      const sameBefore = prev === marker[0];
      const sameAfter = next === marker[0];
      if (
        !sameBefore &&
        !sameAfter &&
        (!prev || !/\s/.test(prev)) &&
        (!wordBoundary || !WORD_CHAR_RE.test(next))
      ) {
        return i;
      }
    }
    i += 1;
  }
  return -1;
}

function pushText(out: MarkdownInline[], value: string) {
  if (!value) return;
  const last = out[out.length - 1];
  if (last?.type === "text") last.value += value;
  else out.push({ type: "text", value });
}

function trimTrailingPunctuation(raw: string): { url: string; rest: string } {
  let url = raw;
  while (url.length > 0) {
    const last = url[url.length - 1];
    if (/[.,;:!?'"，。；：！？]/.test(last)) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === ")") {
      const open = (url.match(/\(/g) ?? []).length;
      const close = (url.match(/\)/g) ?? []).length;
      if (close > open) {
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return { url, rest: raw.slice(url.length) };
}

export function parseInline(text: string): MarkdownInline[] {
  const out: MarkdownInline[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch === "\n") {
      out.push({ type: "break" });
      i += 1;
      continue;
    }

    if (ch === "\\") {
      const match = ESCAPE_RE.exec(text.slice(i));
      if (match) {
        pushText(out, match[1]);
        i += match[0].length;
        continue;
      }
    }

    if (ch === "`") {
      let ticks = 0;
      while (i + ticks < text.length && text[i + ticks] === "`") ticks++;
      const marker = "`".repeat(ticks);
      let end = text.indexOf(marker, i + ticks);
      while (end !== -1) {
        const before = text[end - 1];
        const after = text[end + ticks];
        if (before !== "`" && after !== "`") break;
        end = text.indexOf(marker, end + 1);
      }
      if (end !== -1) {
        let value = text.slice(i + ticks, end);
        if (
          value.length >= 2 &&
          value.startsWith(" ") &&
          value.endsWith(" ") &&
          value.trim().length > 0
        ) {
          value = value.slice(1, -1);
        }
        out.push({ type: "code", value });
        i = end + ticks;
        continue;
      }
      pushText(out, marker);
      i += ticks;
      continue;
    }

    if (ch === "!" && text[i + 1] === "[") {
      const closeBracket = findClosingBracket(text, i + 1);
      if (closeBracket !== -1) {
        const dest = parseLinkDestination(text, closeBracket + 1);
        if (dest) {
          const alt = text.slice(i + 2, closeBracket).trim();
          const safe = safeExternalUrl(dest.url);
          if (safe) {
            out.push({
              type: "link",
              href: safe,
              children: [{ type: "text", value: alt || safe }],
            });
          } else {
            pushText(out, alt);
          }
          i = dest.end;
          continue;
        }
      }
    }

    if (ch === "[") {
      const closeBracket = findClosingBracket(text, i);
      if (closeBracket !== -1) {
        const dest = parseLinkDestination(text, closeBracket + 1);
        if (dest) {
          const label = text.slice(i + 1, closeBracket);
          const safe = safeExternalUrl(dest.url);
          const children = parseInline(label);
          if (safe) {
            out.push({ type: "link", href: safe, children });
          } else {
            out.push(...children);
          }
          i = dest.end;
          continue;
        }
      }
    }

    if (ch === "<") {
      const match = AUTOLINK_RE.exec(text.slice(i));
      if (match) {
        const safe = safeExternalUrl(match[1]);
        if (safe) {
          out.push({
            type: "link",
            href: safe,
            children: [{ type: "text", value: match[1] }],
          });
        } else {
          pushText(out, match[0]);
        }
        i += match[0].length;
        continue;
      }
    }

    if (
      (ch === "h" || ch === "H") &&
      (i === 0 || !WORD_CHAR_RE.test(text[i - 1]))
    ) {
      const match = BARE_URL_RE.exec(text.slice(i));
      if (match) {
        const { url, rest } = trimTrailingPunctuation(match[0]);
        const safe = safeExternalUrl(url);
        if (safe) {
          out.push({
            type: "link",
            href: safe,
            children: [{ type: "text", value: url }],
          });
          if (rest) pushText(out, rest);
          i += match[0].length;
          continue;
        }
      }
    }

    if (ch === "~" && text[i + 1] === "~" && text[i + 2] !== "~") {
      const next = text[i + 2];
      if (next && !/\s/.test(next)) {
        const end = findClosingDelimiter(text, i + 2, "~~");
        if (end !== -1 && end > i + 2) {
          out.push({ type: "del", children: parseInline(text.slice(i + 2, end)) });
          i = end + 2;
          continue;
        }
      }
    }

    if (ch === "*" || ch === "_") {
      const wordBoundary = ch === "_";
      const prev = i > 0 ? text[i - 1] : "";
      const canOpen = !wordBoundary || !WORD_CHAR_RE.test(prev);
      if (canOpen) {
        let matched = false;
        for (const run of [3, 2, 1] as const) {
          const marker = ch.repeat(run);
          if (!text.startsWith(marker, i) || text[i + run] === ch) continue;
          const next = text[i + run];
          if (!next || /\s/.test(next)) continue;
          const end = findClosingDelimiter(text, i + run, marker, wordBoundary);
          if (end !== -1 && end > i + run) {
            const inner = parseInline(text.slice(i + run, end));
            if (run === 3) {
              out.push({
                type: "strong",
                children: [{ type: "em", children: inner }],
              });
            } else if (run === 2) {
              out.push({ type: "strong", children: inner });
            } else {
              out.push({ type: "em", children: inner });
            }
            i = end + run;
            matched = true;
            break;
          }
        }
        if (matched) continue;
      }
    }

    pushText(out, ch);
    i += 1;
  }

  return out;
}

function parseList(
  lines: string[],
  startIndex: number,
): { block: MarkdownBlock; nextIndex: number } {
  const firstMatch = LIST_ITEM_RE.exec(lines[startIndex])!;
  const baseIndent = countIndent(firstMatch[1]);
  const ordered = firstMatch[3] !== undefined;
  const start = ordered ? Number(firstMatch[3]) : 1;
  const markerKind = ordered ? "ol" : firstMatch[2];
  const items: MarkdownListItem[] = [];
  let i = startIndex;

  while (i < lines.length) {
    const match = LIST_ITEM_RE.exec(lines[i]);
    if (!match) break;
    const indent = countIndent(match[1]);
    const itemOrdered = match[3] !== undefined;
    const itemKind = itemOrdered ? "ol" : match[2];
    if (indent !== baseIndent || itemKind !== markerKind) break;

    const contentIndent = indent + match[2].length + 1;
    const itemLines: string[] = [match[4]];
    i += 1;

    while (i < lines.length) {
      const nextLine = lines[i];
      if (!nextLine.trim()) {
        // Peek past blank lines to see if indented continuation belongs to this item.
        let peek = i;
        while (peek < lines.length && !lines[peek].trim()) peek++;
        if (peek < lines.length && countIndent(lines[peek]) >= contentIndent) {
          while (i < peek) {
            itemLines.push("");
            i += 1;
          }
          continue;
        }
        break;
      }
      const nextIndent = countIndent(nextLine);
      if (nextIndent >= contentIndent) {
        itemLines.push(nextLine.slice(Math.min(contentIndent, nextLine.length)));
        i += 1;
        continue;
      }
      const nextListMatch = LIST_ITEM_RE.exec(nextLine);
      if (nextListMatch && nextIndent === baseIndent) break;
      if (isBlockStart(lines, i)) break;
      itemLines.push(nextLine.trimStart());
      i += 1;
    }

    items.push({ blocks: parseBlocks(itemLines) });
    while (i < lines.length && !lines[i].trim()) {
      let peek = i;
      while (peek < lines.length && !lines[peek].trim()) peek++;
      const peekMatch = peek < lines.length ? LIST_ITEM_RE.exec(lines[peek]) : null;
      if (
        peekMatch &&
        countIndent(peekMatch[1]) === baseIndent &&
        (peekMatch[3] !== undefined ? "ol" : peekMatch[2]) === markerKind
      ) {
        i = peek;
      }
      break;
    }
  }

  return { block: { type: "list", ordered, start, items }, nextIndex: i };
}

function parseBlocks(lines: string[]): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    const fenceMatch = FENCE_RE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const fenceChar = marker[0];
      const fenceLen = marker.length;
      const lang = fenceMatch[2].trim().split(/\s+/)[0] ?? "";
      const codeLines: string[] = [];
      i += 1;
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}[ \\t]*$`);
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: "code", lang, value: codeLines.join("\n") });
      continue;
    }

    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const depth = headingMatch[2].length as 1 | 2 | 3 | 4 | 5 | 6;
      const text = (headingMatch[3] ?? "").trim();
      blocks.push({ type: "heading", depth, children: parseInline(text) });
      i += 1;
      continue;
    }

    if (HR_RE.test(line)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const qMatch = BLOCKQUOTE_RE.exec(lines[i]);
        if (!qMatch) break;
        quoteLines.push(qMatch[1]);
        i += 1;
      }
      blocks.push({ type: "blockquote", blocks: parseBlocks(quoteLines) });
      continue;
    }

    if (isTableStart(lines, i)) {
      const align = parseTableDelimiter(lines[i + 1])!;
      const header = normalizeCellCount(splitTableRow(lines[i]), align.length).map(
        parseInline,
      );
      const rows: MarkdownInline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(
          normalizeCellCount(splitTableRow(lines[i]), align.length).map(parseInline),
        );
        i += 1;
      }
      blocks.push({ type: "table", align, header, rows });
      continue;
    }

    if (LIST_ITEM_RE.test(line)) {
      const { block, nextIndex } = parseList(lines, i);
      blocks.push(block);
      i = nextIndex;
      continue;
    }

    const paraLines: string[] = [line.trim()];
    i += 1;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines, i)) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push({ type: "paragraph", children: parseInline(paraLines.join("\n")) });
  }

  return blocks;
}

export function parseReleaseMarkdown(source: string): MarkdownBlock[] {
  const normalized = source.replace(/\r\n?/g, "\n");
  return parseBlocks(normalized.split("\n"));
}
