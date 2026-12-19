import { useRef, useState, type DragEvent } from "react";

type RowEvent = DragEvent<HTMLElement>;
function position(e: RowEvent) {
  const bounds = e.currentTarget.getBoundingClientRect();
  return e.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
}

export function useRowSort(
  moveConnection: (
    id: string,
    group: string,
    target?: string,
    after?: boolean,
  ) => void,
  moveGroup: (source: string, parent: string) => void,
  expand: (group: string) => void,
) {
  const drag = useRef<{ scope: string; id: string } | null>(null);
  const marker = useRef<HTMLElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [showRoot, setShowRoot] = useState(false);
  function clear() {
    window.clearTimeout(timer.current);
    if (marker.current) delete marker.current.dataset.insert;
    marker.current = null;
  }
  function end() {
    clear();
    drag.current = null;
    setShowRoot(false);
  }
  function source(scope: string, id: string) {
    return {
      draggable: true,
      onDragStart(e: RowEvent) {
        drag.current = { scope, id };
        setShowRoot(scope === "connection" || scope.startsWith("folder:"));
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("application/x-mqdesk-row", id);
      },
      onDragEnd: end,
    };
  }
  function destination(
    group?: string,
    target?: string,
    sort?: { scope: string; drop: (id: string, after: boolean) => void },
  ) {
    function accepts() {
      const row = drag.current;
      if (!row) return false;
      if (row.scope.startsWith("folder:"))
        return (
          group !== undefined &&
          !target &&
          group !== row.id &&
          !group.startsWith(row.id + "/")
        );
      return (
        row.scope === sort?.scope ||
        (row.scope === "connection" && group !== undefined)
      );
    }
    function dropInside(e: RowEvent) {
      if (group === undefined || target) return false;
      if (drag.current?.scope !== sort?.scope) return true;
      const { top, height } = e.currentTarget.getBoundingClientRect();
      return Math.abs(e.clientY - top - height / 2) < height / 4;
    }
    return {
      onDragOver(e: RowEvent) {
        if (!accepts()) return;
        e.preventDefault();
        const inside = dropInside(e);
        const insert = inside ? "inside" : position(e);
        if (
          marker.current !== e.currentTarget ||
          marker.current.dataset.insert !== insert
        ) {
          clear();
          marker.current = e.currentTarget;
          if (inside && group)
            timer.current = window.setTimeout(() => expand(group), 600);
        }
        marker.current.dataset.insert = insert;
      },
      onDragLeave(e: RowEvent) {
        if (
          e.relatedTarget instanceof Node &&
          e.currentTarget.contains(e.relatedTarget)
        )
          return;
        if (marker.current === e.currentTarget) clear();
      },
      onDrop(e: RowEvent) {
        if (!accepts() || !drag.current) return;
        e.preventDefault();
        const { id, scope } = drag.current;
        const inside = dropInside(e);
        end();
        const after = position(e) === "after";
        if (scope === "connection" && group !== undefined)
          moveConnection(id, group, target, after);
        else if (inside && group !== undefined) moveGroup(id, group);
        else sort?.drop(id, after);
      },
    };
  }
  function sortable<T>(
    scope: string,
    id: string,
    rows: T[],
    key: (row: T) => string,
    save: (rows: T[]) => void,
    group?: string,
  ) {
    return {
      ...source(scope, id),
      ...destination(group, undefined, {
        scope,
        drop(sourceId, after) {
          const from = rows.findIndex((row) => key(row) === sourceId);
          if (from < 0 || sourceId === id) return;
          const next = rows.slice();
          const [moved] = next.splice(from, 1);
          const to = next.findIndex((row) => key(row) === id) + Number(after);
          if (to === from) return;
          next.splice(to, 0, moved);
          save(next);
        },
      }),
    };
  }
  return {
    sortable,
    showRoot,
    rootDrop: destination(""),
    connectionRow: (id: string, group: string) => ({
      ...source("connection", id),
      ...destination(group, id),
    }),
  };
}
