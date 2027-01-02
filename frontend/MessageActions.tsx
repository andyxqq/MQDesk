import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  Ban,
  ClipboardPaste,
  Copy,
  Filter,
  GitCompare,
  Plus,
} from "lucide-react";
import { copyText } from "./CopyButton";
import type { Message as Log } from "./desktop";
import { tr } from "./i18n";
import type { FieldFilter } from "./messageFilter";
import { displayPayload } from "./payload";
import { QuickEditor } from "./QuickDialogs";
import { newCommand, type QuickCommand } from "./quickCommands";
import { ContextMenu, type MenuTarget } from "./SubscriptionMenu";
import type { Connection } from "./workspace";
import "./messageActions.css";

export type MessageAction =
  | { kind: "only" | "exclude" | "compare" | "baseline" | "clearBaseline"; message: Log }
  | { kind: "field"; message: Log; fieldFilter: FieldFilter };

type Props = {
  profile: Connection;
  focusMode: boolean;
  hasBaseline: boolean;
  saveCommands: (items: QuickCommand[]) => Promise<void>;
  tell: (text: string) => void;
  onAction: (action: MessageAction, archive: boolean) => void;
  children: ReactNode;
};

type Target = MenuTarget & {
  message: Log;
  archive: boolean;
  fill: (message: Log) => void;
};

const Menu = createContext<((target: Target) => void) | null>(null);
const Action = createContext<Props["onAction"] | null>(null);
export const FieldSource = createContext<{
  message: Log;
  archive: boolean;
  tolerant: boolean;
} | null>(null);

export function useFieldAction() {
  const source = useContext(FieldSource);
  const act = useContext(Action);
  if (!source || !act) return;
  return (field: Omit<FieldFilter, "tolerant">) =>
    act(
      {
        kind: "field",
        message: source.message,
        fieldFilter: { ...field, tolerant: source.tolerant },
      },
      source.archive,
    );
}

export function useMessageMenu() {
  const open = useContext(Menu);
  return (message: Log, fill: Target["fill"], archive = false) => {
    if (!open) return {};
    const show = (
      event: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>,
    ) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      const anchor =
        (event.target as HTMLElement).closest<HTMLElement>(
          "button, summary, [contenteditable=true], [tabindex]",
        ) ?? event.currentTarget;
      const rect = anchor.getBoundingClientRect();
      open({
        message,
        fill,
        archive,
        anchor,
        x: "clientX" in event ? event.clientX : rect.left + 16,
        y: "clientY" in event ? event.clientY : rect.bottom,
      });
    };
    return {
      onContextMenu: show,
      onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
        if (
          event.key === "ContextMenu" ||
          (event.shiftKey && event.key === "F10")
        )
          show(event);
      },
    };
  };
}

export function ArchiveSummary({
  message,
  fill,
  ...props
}: React.ComponentProps<"summary"> & {
  message: Log;
  fill: Target["fill"];
}) {
  const menu = useMessageMenu();
  return <summary {...props} {...menu(message, fill, true)} />;
}

export function MessageActions({
  profile,
  focusMode,
  hasBaseline,
  saveCommands,
  tell,
  onAction,
  children,
}: Props) {
  const [target, open] = useState<Target>();
  const [draft, edit] = useState<QuickCommand>();
  useLayoutEffect(() => {
    open(undefined);
    edit(undefined);
  }, [profile.id]);
  async function copy(text: string) {
    if (await copyText(text, tell)) tell(tr("已复制"));
  }
  function menu(position: Target) {
    const { message, archive, fill } = position;
    const act = (kind: Exclude<MessageAction["kind"], "field">) =>
      onAction({ kind, message }, archive);
    const compare: [ReactNode, string, () => void][] = focusMode ? [] : [
      [<GitCompare />, hasBaseline ? tr("与基准对比") : tr("与上一条对比"), () => act("compare")],
    ];
    const clear: [ReactNode, string, () => void][] = hasBaseline
      ? [[<Ban />, tr("取消基准"), () => act("clearBaseline")]] : [];
    return (
      <div className="message-actions">
        <ContextMenu
          target={position}
          label={tr("消息操作")}
          dismiss={() => open(undefined)}
          items={[
            [<Copy />, tr("复制消息"), () => copy(displayPayload(message))],
            [<Copy />, tr("复制 Topic"), () => copy(message.topic)],
            [<Filter />, tr("仅看此 Topic"), () => act("only")],
            [<Ban />, tr("排除此 Topic"), () => act("exclude")],
            ...compare,
            [<ClipboardPaste />, tr("填入发布区"), () => fill(message)],
            [
              <Plus />,
              tr("创建快捷指令"),
              () =>
                edit(
                  newCommand({
                    topic: message.topic,
                    literalTopic: true,
                    payload: displayPayload(message),
                    format: message.binary ? "Hex" : "Text",
                    qos: message.qos,
                    retain: message.retain,
                  }),
                ),
            ],
            [<GitCompare />, tr("设为对比基准"), () => act("baseline")],
            ...clear,
          ]}
        />
      </div>
    );
  }
  return (
    <Action.Provider value={onAction}>
      <Menu.Provider value={open}>{children}</Menu.Provider>
      {target && createPortal(menu(target), document.body)}
      {draft &&
        createPortal(
          <QuickEditor
            initial={draft}
            variables={profile.variables}
            clientId={profile.client}
            title={tr("新建快捷指令")}
            close={() => edit(undefined)}
            save={(item) => saveCommands([...profile.quickCommands, item])}
          />,
          document.body,
        )}
    </Action.Provider>
  );
}
