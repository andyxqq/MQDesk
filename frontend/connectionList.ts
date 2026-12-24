type Row = {
  id: string;
  name: string;
  host: string;
  client: string;
  group: string;
};

export function togglePin(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((key) => key !== id) : [id, ...ids];
}

export function connectionList<T extends Row>(
  ordered: T[],
  groups: string[],
  folded: string[],
  pins: string[],
  query: string,
) {
  const term = query.trim().toLowerCase();
  const matches = term
    ? ordered.filter(({ name, host, client }) =>
        [name, host.split(/[?#]/, 1)[0], client].some((value) =>
          value.toLowerCase().includes(term),
        ),
      )
    : ordered;
  const byId = new Map(matches.map((row) => [row.id, row]));
  const pinned: T[] = [];
  for (const id of pins) {
    const row = byId.get(id);
    if (row) pinned.push(row);
    byId.delete(id);
  }
  const rows = new Map<string, T[]>();
  for (const row of byId.values()) {
    if (!rows.has(row.group)) rows.set(row.group, []);
    rows.get(row.group)!.push(row);
  }
  const visible = new Set(rows.keys());
  if (term) {
    for (const path of visible) {
      const slash = path.lastIndexOf("/");
      if (slash >= 0) visible.add(path.slice(0, slash));
    }
  }
  const sections = ["", ...groups]
    .filter((group) =>
      term
        ? visible.has(group)
        : !folded.some((path) => group.startsWith(path + "/")),
    )
    .map((group) => ({
      group,
      pinned: false,
      collapsed: !term && folded.includes(group),
      items: rows.get(group) ?? [],
    }));
  if (pinned.length)
    sections.unshift({
      group: "",
      pinned: true,
      collapsed: false,
      items: pinned,
    });
  return { sections, filtering: !!term, count: matches.length };
}
