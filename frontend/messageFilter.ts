import { detailPayload } from "./payload";
import type { Message } from "./desktop";
import { jsonFragments } from "./jsonFragments";
import { readJsonPath } from "./jsonPath";

export type FieldFilter = {
  path: string;
  fragmentIndex: number;
  value: string;
  tolerant: boolean;
};
export type MessageFilters = {
  only?: string;
  hidden?: string[];
  fieldFilter?: FieldFilter;
};

export function changeTopic(
  filters: MessageFilters,
  topic: string,
  only: boolean,
): MessageFilters {
  if (only) return { ...filters, only: topic };
  return {
    ...filters,
    only: filters.only === topic ? undefined : filters.only,
    hidden: [...new Set([...(filters.hidden ?? []), topic])],
  };
}

// Compare decimal digits and scale without expanding exponents or rounding to double.
function decimal(token: string) {
  const [mantissa, exponent = "0"] = token.split(/[eE]/);
  const [whole, fraction = ""] = mantissa.replace(/^-/, "").split(".");
  const digits = (whole + fraction).replace(/^0+/, "");
  if (!digits) return "0";
  let end = digits.length;
  while (digits[end - 1] === "0") end--;
  const significant = digits.slice(0, end);
  const scale = BigInt(exponent) + BigInt(digits.length - significant.length - fraction.length);
  return (token.startsWith("-") ? "-" : "") + significant + "e" + scale;
}

// Validate first, then tag string values and numbers separately. Keep keys
// unchanged for JSON paths. Older WebViews lack JSON.parse reviver context.
function parseExact(raw: string): unknown {
  JSON.parse(raw);
  return JSON.parse(raw.replace(
    /"(?:[^"\\]|\\.)*"(\s*:)?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    (token, key) => key ? token : token[0] === '"'
      ? '"s' + token.slice(1)
      : '"n' + decimal(token) + '"',
  ));
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        equal(
          (a as Record<string, unknown>)[key],
          (b as Record<string, unknown>)[key],
        ),
    )
  );
}

export function fieldMatcher(filter: FieldFilter) {
  const expected = parseExact(filter.value);
  const cache = new WeakMap<Message, boolean>();
  function test(message: Message) {
    try {
      const { text, binary } = detailPayload(message, "Text");
      let document: unknown;
      let decoded = !binary;
      try {
        const raw = binary
          ? new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(binary.bytes)
          : text;
        decoded = true;
        document = parseExact(raw);
        if (filter.fragmentIndex !== 0) return false;
      } catch {
        if (!filter.tolerant) return false;
        const fragment = jsonFragments(text, decoded ? undefined : binary)?.[filter.fragmentIndex];
        if (!fragment) return false;
        document = parseExact(fragment.raw);
      }
      const result = readJsonPath(document, filter.path);
      return result.status === "found" && equal(result.value, expected);
    } catch {
      return false;
    }
  }
  return (message: Message) => {
    const cached = cache.get(message);
    if (cached !== undefined) return cached;
    const matches = test(message);
    cache.set(message, matches);
    return matches;
  };
}
