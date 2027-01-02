const identifier = /^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u;

export function propertyPath(key: string) {
  return identifier.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
}

export function parseJsonPath(path: string) {
  if (path[0] !== "$") return;
  const parts: (string | number)[] = [];
  const segment = /\.([^.[\]]+)|\[(0|[1-9]\d*)\]|\[("(?:[^"\\]|\\.)*")\]/uy;
  for (let i = 1; i < path.length;) {
    segment.lastIndex = i;
    const match = segment.exec(path);
    if (!match) return;
    if (match[1]) {
      if (!identifier.test(match[1])) return;
      parts.push(match[1]);
    } else if (match[2]) {
      const index = Number(match[2]);
      if (!Number.isSafeInteger(index)) return;
      parts.push(index);
    } else {
      try {
        parts.push(JSON.parse(match[3]));
      } catch {
        return;
      }
    }
    i = segment.lastIndex;
  }
  return parts;
}

// Pass a parsed document so multiple fields can share it.
export function readJsonPath(value: unknown, path: string) {
  const parts = parseJsonPath(path);
  if (!parts) return { status: "invalid" } as const;
  for (const key of parts) {
    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value) !== (typeof key === "number") ||
      !Object.prototype.hasOwnProperty.call(value, key)
    )
      return { status: "missing" } as const;
    value = (value as Record<string | number, unknown>)[key];
  }
  return { status: "found", value } as const;
}
