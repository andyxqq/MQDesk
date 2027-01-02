import { useTranslation } from "react-i18next";
import { useEffect, useId, useRef, useState } from "react";
import { Copy, Plus, Send, SquarePen, Star, Trash2 } from "lucide-react";
import { ContextMenu, type MenuTarget } from "./SubscriptionMenu";
import type { QuickCommand } from "./quickCommands";
import { previewTopic, type Variables } from "./topicVariables";
import "./quickPanel.css";
import { tr } from "./i18n";

type Props = {
  commands: QuickCommand[];
  variables: Variables;
  online: boolean;
  send: (item: QuickCommand) => Promise<void>;
  reorder: (items: QuickCommand[]) => void;
  action: (
    kind:
      | "new"
      | "pick"
      | "draft"
      | "edit"
      | "copy"
      | "apply"
      | "favorite"
      | "delete",
    item?: QuickCommand,
  ) => void;
};

function CommandButton({
  item,
  variables,
  online,
  send,
  open,
  drag,
}: Pick<Props, "variables" | "online" | "send"> & {
  item: QuickCommand;
  open: (target: MenuTarget) => void;
  drag: React.MutableRefObject<string | null>;
}) {
  const id = useId();
  const tip = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const { topic, error } = previewTopic(item.topic, variables, item.literalTopic);
  const blocked = !online || !!error || status === "sending";
  useEffect(() => {
    if (status !== "sent") return;
    const timer = window.setTimeout(() => setStatus("idle"), 1500);
    return () => window.clearTimeout(timer);
  }, [status]);

  function show(button: HTMLButtonElement) {
    if (drag.current !== null) return;
    const box = tip.current!;
    const rect = button.getBoundingClientRect();
    const below = innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    box.style.maxHeight = `${Math.max(above, below)}px`;
    box.showPopover();
    box.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${box.offsetHeight <= below ? rect.bottom : rect.top - box.offsetHeight}px`;
  }

  return (
    <div
      className="quick-entry"
      onMouseLeave={() => tip.current?.hidePopover()}
    >
      <button
        type="button"
        data-command={item.id}
        data-color={item.color}
        aria-describedby={id}
        aria-disabled={blocked}
        aria-haspopup="menu"
        onMouseEnter={(e) => show(e.currentTarget)}
        onFocus={(e) => {
          if (e.currentTarget.matches(":focus-visible")) show(e.currentTarget);
        }}
        onBlur={() => tip.current?.hidePopover()}
        onKeyDown={(e) => {
          if (e.key === "Escape") tip.current?.hidePopover();
          if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
            e.preventDefault();
            const anchor = e.currentTarget;
            const rect = anchor.getBoundingClientRect();
            open({ anchor, x: rect.left, y: rect.bottom });
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          tip.current?.hidePopover();
          open({ anchor: e.currentTarget, x: e.clientX, y: e.clientY });
        }}
        draggable
        onDragStart={(e) => {
          tip.current?.hidePopover();
          drag.current = item.id;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", item.id);
        }}
        onDragEnd={() => {
          window.setTimeout(() => {
            drag.current = null;
          }, 0);
        }}
        onClick={async () => {
          if (blocked || drag.current !== null) return;
          setStatus("sending");
          try {
            await send(item);
            setStatus("sent");
          } catch {
            setStatus("idle");
          }
        }}
      >
        <span>{item.name}</span>
        {error && <b aria-label={error}>!</b>}
        <span role="status">
          {status === "sent"
            ? tr("✓ 已发送")
            : status === "sending"
              ? tr("发送中")
              : ""}
        </span>
      </button>
      <div
        ref={tip}
        id={id}
        role="tooltip"
        popover="manual"
        className="quick-tip"
      >
        <strong>{item.name}</strong>
        {error && <div>{error}</div>}
        {!online && <div>{tr("未连接，无法发送")}</div>}
        <div>{tr("主题：{{topic}}", { topic: topic ?? item.topic })}</div>
        <div>
          QoS {item.qos} · Retain {item.retain ? tr("是") : tr("否")}
          {item.payloadTemplate ? ` · ${tr("动态变量")}` : ""}
        </div>
        <div>
          {tr("消息内容（{{format}}）：{{payload}}", {
            format: item.format,
            payload: item.payload,
          })}
        </div>
      </div>
    </div>
  );
}

export function QuickPanel({
  commands,
  variables,
  online,
  send,
  reorder,
  action,
}: Props) {
  const { t } = useTranslation();
  const drag = useRef<string | null>(null);
  const [menu, setMenu] = useState<
    (MenuTarget & { item?: QuickCommand }) | null
  >(null);
  const item = menu?.item;
  return (
    <>
      <section
        className="quick-commands"
        aria-label={tr("快捷发送面板")}
        onScroll={(e) =>
          e.currentTarget
            .querySelector<HTMLElement>(".quick-tip:popover-open")
            ?.hidePopover()
        }
        onDragOver={(e) => {
          if (drag.current !== null) e.preventDefault();
        }}
        onDrop={(e) => {
          if (drag.current === null) return;
          e.preventDefault();
          const target = (e.target as Element).closest<HTMLElement>(
            "[data-command]",
          );
          const from = commands.findIndex((c) => c.id === drag.current);
          const to = target
            ? commands.findIndex((c) => c.id === target.dataset.command)
            : commands.length - 1;
          if (from < 0 || to < 0 || from === to) return;
          const items = commands.slice();
          items.splice(to, 0, ...items.splice(from, 1));
          reorder(items);
        }}
      >
        {commands.map((item) => (
          <CommandButton
            key={item.id}
            item={item}
            variables={variables}
            online={online}
            send={send}
            drag={drag}
            open={(target) => setMenu({ ...target, item })}
          />
        ))}
        <button
          type="button"
          className="quick-add"
          aria-haspopup="menu"
          aria-expanded={!!menu && !item}
          onClick={(e) => {
            const anchor = e.currentTarget;
            const rect = anchor.getBoundingClientRect();
            setMenu({ anchor, x: rect.left, y: rect.bottom + 4 });
          }}
        >
          {tr("＋ 添加")}
        </button>
      </section>
      {menu && (
        <ContextMenu
          target={menu}
          label={item ? tr("快捷按钮操作") : tr("添加快捷按钮")}
          dismiss={() => setMenu(null)}
          items={
            item
              ? [
                  [<SquarePen />, tr("编辑"), () => action("edit", item)],
                  [<Copy />, tr("复制为新按钮"), () => action("copy", item)],
                  [<Send />, tr("填入发布区"), () => action("apply", item)],
                  [<Star />, tr("添加到收藏"), () => action("favorite", item)],
                  [<Trash2 />, tr("删除"), () => action("delete", item), true],
                ]
              : [
                  [<Plus />, tr("手动添加"), () => action("new")],
                  [<Star />, tr("从收藏夹添加"), () => action("pick")],
                  [<Send />, tr("从发布区添加"), () => action("draft")],
                ]
          }
        />
      )}
    </>
  );
}
