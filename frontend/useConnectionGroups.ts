import { useState, useRef, useEffect } from "react";
import { connectionList } from "./connectionList";
import { useRowSort } from "./useRowSort";

import { moveProfiles } from "./desktop";

import { tr } from "./i18n";
import {
  storedNames,
  connectionOrderKey,
  inSavedOrder,
  pinsKey,
  demoKey,
  initial,
  demoGroup,
  groupsKey,
  Connection,
} from "./workspace";

type Props = {
  setFolded: React.Dispatch<React.SetStateAction<string[]>>;
  connections: Connection[];
  profileWrite: React.RefObject<boolean>;
  tell: (message: string) => void;
  createdGroups: string[];
  folded: string[];
  setSavingProfile: (saving: boolean) => void;
  patchProfile: (id: string, data: Partial<Connection>) => void;
  groupTarget: string;
  modal: string;
  setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
  setCreatedGroups: React.Dispatch<React.SetStateAction<string[]>>;
  dialog: (name: string) => void;
};

export function useConnectionGroups({
  setFolded,
  connections,
  profileWrite,
  tell,
  createdGroups,
  folded,
  setSavingProfile,
  patchProfile,
  groupTarget,
  modal,
  setConnections,
  setCreatedGroups,
  dialog,
}: Props) {
  const { sortable, showRoot, rootDrop, connectionRow } = useRowSort(
    moveConnection,
    (source, parent) => changeGroup(source.split("/").at(-1)!, { source, parent }),
    (group) =>
      setFolded((prev) => (prev.includes(group) ? prev.filter((path) => path !== group) : prev)),
  );
  const [connectionOrder, setConnectionOrder] = useState(() => storedNames(connectionOrderKey));
  const orderedConnections = inSavedOrder(connections, connectionOrder, (row) => row.id);
  function saveOrder(key: string, names: string[], update: (names: string[]) => void) {
    if (profileWrite.current) return tell(tr("正在保存，请稍候"));
    try {
      localStorage.setItem(key, JSON.stringify(names));
      update(names);
    } catch (error) {
      tell(tr("保存排序失败：{{error}}", { error: String(error) }));
    }
  }
  const paths = new Set<string>();
  for (const path of [...connections.map((item) => item.group), ...createdGroups]) {
    let prefix = "";
    for (const part of path.split("/")) {
      prefix = prefix ? `${prefix}/${part}` : part;
      if (prefix) paths.add(prefix);
    }
  }
  // Traverse siblings in saved order so moving a folder carries its subtree.
  const parentOf = (path: string) => path.substring(0, path.lastIndexOf("/"));
  const children = new Map<string, string[]>();
  for (const path of new Set([...createdGroups, ...[...paths].sort()])) {
    const parent = parentOf(path);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(path);
  }
  const groups: string[] = [];
  const pending = [...(children.get("") ?? [])].reverse();
  while (pending.length) {
    const path = pending.pop()!;
    groups.push(path);
    pending.push(...[...(children.get(path) ?? [])].reverse());
  }
  const [pins, setPins] = useState(() => storedNames(pinsKey));
  const [connectionQuery, setConnectionQuery] = useState<string | null>(null);
  const [cursor, setCursor] = useState(-1);
  const searchInput = useRef<HTMLInputElement>(null);
  const { sections, filtering, count } = connectionList(
    orderedConnections,
    groups,
    folded,
    pins,
    connectionQuery ?? "",
  );
  const results =
    connectionQuery === null
      ? []
      : sections.flatMap((section) => (section.collapsed ? [] : section.items));
  const highlighted = results[cursor]?.id;
  useEffect(() => {
    if (highlighted)
      document.querySelector(".nav.search-hit")?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);
  function updateSearch(value: string | null) {
    if (value !== null) searchInput.current?.closest("section")?.scrollTo(0, 0);
    setConnectionQuery(value);
    setCursor(-1);
  }
  async function moveConnection(id: string, group: string, target?: string, after = false) {
    if (profileWrite.current) return tell(tr("正在保存，请稍候"));
    const item = connections.find((row) => row.id === id);
    if (!item || target === id) return;
    const order = orderedConnections.map((row) => row.id).filter((key) => key !== id);
    const index = target === undefined ? order.length : order.indexOf(target) + Number(after);
    order.splice(index, 0, id);
    if (item.group === group) return saveOrder(connectionOrderKey, order, setConnectionOrder);

    profileWrite.current = true;
    setSavingProfile(true);
    try {
      localStorage.setItem(connectionOrderKey, JSON.stringify(order));
      if (item.real) await moveProfiles({ [id]: group });
      else localStorage.setItem(demoKey(id), group);
      setConnectionOrder(order);
      patchProfile(id, { group });
      setFolded((prev) => prev.filter((path) => path !== group));
    } catch (error) {
      tell(tr("移动连接失败：{{error}}", { error: String(error) }));
      localStorage.setItem(connectionOrderKey, JSON.stringify(connectionOrder));
    } finally {
      profileWrite.current = false;
      setSavingProfile(false);
    }
  }
  async function changeGroup(name: string, relocation?: { source: string; parent: string }) {
    if (profileWrite.current) return;
    const source = relocation?.source ?? groupTarget;
    const deleting = !relocation && modal === "删除分组";
    const creating = !relocation && (modal === "新建分组" || modal === "新建子分组");
    const parent = relocation?.parent ?? (creating ? source : parentOf(source));
    if (
      relocation &&
      (parent === parentOf(source) || parent === source || parent.startsWith(source + "/"))
    )
      return;
    const dest = deleting ? parent : [parent, name].filter(Boolean).join("/");
    if (!deleting && (!name || name.includes("/") || name === "根目录" || paths.has(dest)))
      return tell(tr("名称不能为空、包含 /、使用根目录或与同级分组重名"));
    const affected = (path: string) =>
      !creating && (path === source || path.startsWith(source + "/"));
    const move = (path: string) =>
      !affected(path) ? path : deleting ? parent : dest + path.slice(source.length);
    const next = deleting
      ? groups.filter((path) => !affected(path))
      : creating
        ? [...groups, dest]
        : relocation
          ? [...groups.filter((path) => !affected(path)), ...groups.filter(affected).map(move)]
          : groups.map(move);
    const changes = Object.fromEntries(
      connections
        .filter((item) => item.real && affected(item.group))
        .map((item) => [item.id, move(item.group)]),
    );
    profileWrite.current = true;
    setSavingProfile(true);
    const oldDemos = initial
      .map(({ id }) => ({ id, group: demoGroup(id) }))
      .filter((row) => affected(row.group));
    try {
      localStorage.setItem(groupsKey, JSON.stringify(next));
      for (const row of oldDemos) localStorage.setItem(demoKey(row.id), move(row.group));
      if (Object.keys(changes).length) await moveProfiles(changes);
      setConnections((prev) =>
        prev.map((item) => (affected(item.group) ? { ...item, group: move(item.group) } : item)),
      );
      setCreatedGroups(next);
      setFolded((prev) => prev.filter((path) => !affected(path) && !dest.startsWith(path + "/")));
      dialog("");
    } catch (error) {
      tell(tr("保存分组失败：{{error}}", { error: String(error) }));
      localStorage.setItem(groupsKey, JSON.stringify(createdGroups));
      for (const row of oldDemos) localStorage.setItem(demoKey(row.id), row.group);
    } finally {
      profileWrite.current = false;
      setSavingProfile(false);
    }
  }
  return {
    pins,
    setPins,
    groups,
    changeGroup,
    connectionQuery,
    updateSearch,
    filtering,
    rootDrop,
    showRoot,
    count,
    searchInput,
    results,
    highlighted,
    cursor,
    setCursor,
    sections,
    sortable,
    parentOf,
    saveOrder,
    connectionRow,
  };
}
