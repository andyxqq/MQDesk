import type { PayloadFormat } from "./payload";
import type { Variables } from "./topicVariables";
import { tr } from "./i18n";

export type BuiltinTemplateVar = {
  token: string;
  expr: string;
  label: string;
  numeric: boolean;
  description: () => string;
  example: string;
};

export const builtinTemplateVariables: readonly BuiltinTemplateVar[] = [
  {
    token: "$clientId",
    expr: "${$clientId}",
    label: "$clientId",
    numeric: false,
    description: () => tr("当前连接使用的 Client ID"),
    example: "mqdesk-client-1",
  },
  {
    token: "$timestamp",
    expr: "${$timestamp}",
    label: "$timestamp",
    numeric: true,
    description: () => tr("当前 Unix 秒时间戳（整数）"),
    example: "1735056000",
  },
  {
    token: "$timestampMs",
    expr: "${$timestampMs}",
    label: "$timestampMs",
    numeric: true,
    description: () => tr("当前 Unix 毫秒时间戳（整数）"),
    example: "1735056000123",
  },
  {
    token: "$datetime",
    expr: "${$datetime}",
    label: "$datetime",
    numeric: false,
    description: () => tr("UTC ISO 8601 时间（带 Z）"),
    example: "2026-12-24T15:20:00.123Z",
  },
  {
    token: "$uuid",
    expr: "${$uuid}",
    label: "$uuid",
    numeric: false,
    description: () => tr("每条消息新生成的 UUID v4"),
    example: "550e8400-e29b-41d4-a716-446655440000",
  },
  {
    token: "$randomInt",
    expr: "${$randomInt(20,35)}",
    label: "$randomInt(min,max)",
    numeric: true,
    description: () => tr("含两端的随机整数（每次调用独立取值）"),
    example: "28",
  },
  {
    token: "$increment",
    expr: "${$increment}",
    label: "$increment",
    numeric: true,
    description: () => tr("从 1 开始的递增序号"),
    example: "1",
  },
];

export function supportsPayloadTemplate(format: PayloadFormat) {
  return format === "Text" || format === "JSON";
}

export class TemplateCounter {
  private counts = new Map<string, number>();
  next(key: string) {
    const val = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, val);
    return val;
  }
  peek(key: string) {
    return (this.counts.get(key) ?? 0) + 1;
  }
}

export const templateCounter = new TemplateCounter();

export function templateSourceKey(profileId: string, source: string) {
  return `${profileId}\0${source}`;
}

export type TemplateOptions = {
  format: PayloadFormat;
  variables: Variables;
  clientId: string;
  now?: Date;
  consume?: boolean;
  peekIncrement?: () => number;
  nextIncrement?: () => number;
};

type ParsedExpr =
  | { raw: string; kind: "user"; name: string; numeric: false }
  | { raw: string; kind: "clientId" | "datetime" | "uuid"; numeric: false }
  | { raw: string; kind: "timestamp" | "timestampMs" | "increment"; numeric: true }
  | { raw: string; kind: "randomInt"; min: number; max: number; numeric: true };

type TemplateSegment =
  | { isExpr: false; literal: string }
  | { isExpr: true; expr: ParsedExpr; inString: boolean; rawToken: string };

const userVarRe = /^[A-Za-z_][A-Za-z0-9_]*$/;
const randomIntRe = /^\$randomInt\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/;

function parseExpr(raw: string): ParsedExpr {
  const expr = raw.trim();
  if (!expr) throw new Error(tr("变量表达式不能为空：${}"));
  if (expr.startsWith("$")) {
    switch (expr) {
      case "$clientId":
        return { raw, kind: "clientId", numeric: false };
      case "$timestamp":
        return { raw, kind: "timestamp", numeric: true };
      case "$timestampMs":
        return { raw, kind: "timestampMs", numeric: true };
      case "$datetime":
        return { raw, kind: "datetime", numeric: false };
      case "$uuid":
        return { raw, kind: "uuid", numeric: false };
      case "$increment":
        return { raw, kind: "increment", numeric: true };
    }
    if (expr.startsWith("$randomInt(")) {
      const m = randomIntRe.exec(expr);
      if (!m) {
        throw new Error(
          tr("随机整数参数无效：{{token}}，示例 ${$randomInt(20,35)}", {
            token: `\${${raw}}`,
          }),
        );
      }
      const min = Number(m[1]);
      const max = Number(m[2]);
      if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
        throw new Error(
          tr("随机整数参数超出范围：{{token}}", { token: `\${${raw}}` }),
        );
      }
      if (min > max) {
        throw new Error(
          tr("随机整数下界不能大于上界：{{token}}", { token: `\${${raw}}` }),
        );
      }
      return { raw, kind: "randomInt", min, max, numeric: true };
    }
    throw new Error(
      tr("不支持的内置变量：{{token}}", { token: `\${${raw}}` }),
    );
  }
  if (!userVarRe.test(expr)) {
    throw new Error(tr("变量名无效：{{token}}", { token: `\${${raw}}` }));
  }
  return { raw, kind: "user", name: expr, numeric: false };
}

function countBackslashes(text: string, index: number) {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) count++;
  return count;
}

function isJsonBoundary(ch: string | undefined) {
  return (
    ch === undefined ||
    ch === " " ||
    ch === "\t" ||
    ch === "\r" ||
    ch === "\n" ||
    ch === ":" ||
    ch === "," ||
    ch === "[" ||
    ch === "]" ||
    ch === "{" ||
    ch === "}"
  );
}

function parseTemplate(template: string, isJson: boolean) {
  const segments: TemplateSegment[] = [];
  let literal = "";
  let inString = false;
  let hasIncrement = false;

  const flush = () => {
    if (literal) {
      segments.push({ isExpr: false, literal });
      literal = "";
    }
  };

  for (let i = 0; i < template.length; ) {
    const ch = template[i];
    if (isJson && ch === '"' && countBackslashes(template, i) % 2 === 0) {
      inString = !inString;
      literal += ch;
      i++;
      continue;
    }
    if (ch === "$" && template[i + 1] === "{") {
      if (countBackslashes(template, i) % 2 === 1) {
        if (literal.endsWith("\\")) {
          literal = literal.slice(0, -1);
        } else {
          const prev = segments[segments.length - 1];
          if (prev && !prev.isExpr && prev.literal.endsWith("\\")) {
            prev.literal = prev.literal.slice(0, -1);
          }
        }
        literal += "${";
        i += 2;
        continue;
      }
      const closeIdx = template.indexOf("}", i + 2);
      if (closeIdx < 0) {
        throw new Error(
          tr("变量缺少右花括号：{{expr}}", { expr: template.slice(i) }),
        );
      }
      const rawExpr = template.slice(i + 2, closeIdx);
      const expr = parseExpr(rawExpr);
      if (isJson && !inString) {
        if (!expr.numeric) {
          throw new Error(
            tr("JSON 字符串外仅允许数值型变量：{{token}}", {
              token: `\${${rawExpr}}`,
            }),
          );
        }
        if (
          !isJsonBoundary(template[i - 1]) ||
          !isJsonBoundary(template[closeIdx + 1])
        ) {
          throw new Error(
            tr("JSON 字符串外变量必须作为完整数值：{{token}}", {
              token: `\${${rawExpr}}`,
            }),
          );
        }
      }
      if (expr.kind === "increment") hasIncrement = true;
      flush();
      segments.push({
        isExpr: true,
        expr,
        inString,
        rawToken: template.slice(i, closeIdx + 1),
      });
      i = closeIdx + 1;
      continue;
    }
    literal += ch;
    i++;
  }
  flush();
  return { segments, hasIncrement };
}

function jsonEscapeInner(value: string) {
  return JSON.stringify(value).slice(1, -1);
}

function makeUuid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
    return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

function randomIntInclusive(min: number, max: number) {
  if (min === max) return min;
  const span = max - min + 1;
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function" && span <= 0x100000000) {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / span) * span;
    let value: number;
    do {
      crypto.getRandomValues(buf);
      value = buf[0];
    } while (value >= limit);
    return min + (value % span);
  }
  return min + Math.floor(Math.random() * span);
}

export function renderPayloadTemplate(
  template: string,
  opts: TemplateOptions,
): string {
  if (!supportsPayloadTemplate(opts.format))
    throw new Error(tr("仅 Text 和 JSON 格式支持动态变量"));
  const isJson = opts.format === "JSON";
  const { segments, hasIncrement } = parseTemplate(template, isJson);
  const now = opts.now ?? new Date();
  const nowMs = now.getTime();
  const nowSec = Math.floor(nowMs / 1000);
  const nowIso = now.toISOString();
  let cachedUuid = "";

  const resolved = segments.map((seg) => {
    if (!seg.isExpr) return seg.literal;
    let val = "";
    switch (seg.expr.kind) {
      case "user":
        if (!Object.hasOwn(opts.variables, seg.expr.name)) {
          throw new Error(
            tr("缺少变量：{{name}}（{{token}}）", {
              name: seg.expr.name,
              token: `\${${seg.expr.raw}}`,
            }),
          );
        }
        val = opts.variables[seg.expr.name];
        break;
      case "clientId":
        val = opts.clientId;
        break;
      case "timestamp":
        val = String(nowSec);
        break;
      case "timestampMs":
        val = String(nowMs);
        break;
      case "datetime":
        val = nowIso;
        break;
      case "uuid":
        if (!cachedUuid) cachedUuid = makeUuid();
        val = cachedUuid;
        break;
      case "randomInt":
        val = String(randomIntInclusive(seg.expr.min, seg.expr.max));
        break;
      case "increment":
        return "";
    }
    return isJson && seg.inString ? jsonEscapeInner(val) : val;
  });

  const build = (incValue: string) =>
    segments
      .map((seg, i) =>
        seg.isExpr && seg.expr.kind === "increment" ? incValue : resolved[i],
      )
      .join("");

  const peekValue = String(
    hasIncrement && opts.peekIncrement ? opts.peekIncrement() : 1,
  );
  let output = build(peekValue);
  if (isJson && output !== "") {
    try {
      JSON.parse(output);
    } catch {
      throw new Error(tr("变量替换后的 JSON 格式有误"));
    }
  }
  if (opts.consume && hasIncrement && opts.nextIncrement) {
    const seqValue = String(opts.nextIncrement());
    if (seqValue !== peekValue) output = build(seqValue);
  }
  return output;
}

export function validateTemplateSyntax(format: PayloadFormat, template: string) {
  if (!supportsPayloadTemplate(format))
    throw new Error(tr("仅 Text 和 JSON 格式支持动态变量"));
  const isJson = format === "JSON";
  const { segments } = parseTemplate(template, isJson);
  const text = segments
    .map((seg) => {
      if (!seg.isExpr) return seg.literal;
      if (seg.expr.kind === "randomInt") return String(seg.expr.min);
      if (seg.expr.numeric) return "1";
      return "sample";
    })
    .join("");
  if (isJson && text !== "") {
    try {
      JSON.parse(text);
    } catch {
      throw new Error(tr("含动态变量的 JSON 格式有误，请检查括号、引号和占位符位置"));
    }
  }
}

export function previewPayloadTemplate(
  template: string,
  opts: Omit<TemplateOptions, "consume">,
) {
  try {
    const text = renderPayloadTemplate(template, { ...opts, consume: false });
    const bytes = new TextEncoder().encode(text).length;
    return { text, bytes };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

// Detects unescaped built-in (${$...}) or defined user (${name}) variables in literal Text/JSON payloads.
export function detectDynamicVariables(
  text: string,
  format: PayloadFormat,
  variables: Variables,
): string[] {
  if (!supportsPayloadTemplate(format) || !text.includes("${")) return [];
  const found: string[] = [];
  const seen = new Set<string>();
  const builtinTokens = new Set(builtinTemplateVariables.map((v) => v.token));

  for (let i = 0; i < text.length; ) {
    if (text[i] === "$" && text[i + 1] === "{") {
      if (countBackslashes(text, i) % 2 === 1) {
        i += 2;
        continue;
      }
      const closeIdx = text.indexOf("}", i + 2);
      if (closeIdx < 0) break;
      const raw = text.slice(i + 2, closeIdx).trim();
      let matched = false;
      if (raw.startsWith("$")) {
        if (builtinTokens.has(raw) || randomIntRe.test(raw)) matched = true;
      } else if (userVarRe.test(raw) && Object.hasOwn(variables, raw)) {
        matched = true;
      }
      if (matched) {
        const token = `\${${raw}}`;
        if (!seen.has(token)) {
          seen.add(token);
          found.push(token);
          if (found.length >= 3) break;
        }
      }
      i = closeIdx + 1;
      continue;
    }
    i++;
  }
  return found;
}

// Formats a JSON template while preserving every unescaped ${...} placeholder verbatim.
export function formatJsonTemplate(template: string) {
  const numericTokens: { marker: string; raw: string }[] = [];
  let counter = 0;
  let inString = false;
  let out = "";

  for (let i = 0; i < template.length; ) {
    const ch = template[i];
    if (ch === '"' && countBackslashes(template, i) % 2 === 0) {
      inString = !inString;
      out += ch;
      i++;
      continue;
    }
    if (ch === "$" && template[i + 1] === "{") {
      if (countBackslashes(template, i) % 2 === 1) {
        out += "${";
        i += 2;
        continue;
      }
      const closeIdx = template.indexOf("}", i + 2);
      if (closeIdx < 0) {
        return {
          body: template,
          warning: tr("变量缺少右花括号：{{expr}}", {
            expr: template.slice(i),
          }),
        };
      }
      const raw = template.slice(i, closeIdx + 1);
      if (!inString) {
        const marker = String(900719000000000 + counter++);
        if (template.includes(marker)) {
          return {
            body: template,
            warning: tr("无法格式化当前内容，请手动检查格式"),
          };
        }
        numericTokens.push({ marker, raw });
        out += marker;
      } else {
        out += raw;
      }
      i = closeIdx + 1;
      continue;
    }
    out += ch;
    i++;
  }

  let formatted: string;
  try {
    formatted = JSON.stringify(JSON.parse(out), null, 2);
  } catch {
    return {
      body: template,
      warning: tr("含动态变量的 JSON 格式有误，请检查括号、引号和占位符位置"),
    };
  }
  for (const { marker, raw } of numericTokens) {
    formatted = formatted.replace(marker, raw);
  }
  return { body: formatted, warning: "" };
}
