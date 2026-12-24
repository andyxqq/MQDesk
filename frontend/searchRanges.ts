export type Range = [number, number];

export function ranges(text: string, pattern: RegExp) {
  const hits: Range[] = [];
  for (const match of text.matchAll(pattern)) {
    if (!match[0].length) continue;
    hits.push([match.index!, match.index! + match[0].length]);
    if (hits.length === 500) break;
  }
  return hits;
}
