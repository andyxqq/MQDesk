import { useTranslation } from "react-i18next";
import { useState } from "react";
import { createPortal } from "react-dom";
import type { Favorite } from "./desktop";
import type { FavoriteDraft } from "./Favorites";
import { Modal, dismissModal } from "./Modal";
import { QuickEditor, QuickPicker } from "./QuickDialogs";
import { QuickPanel } from "./QuickPanel";
import { newCommand, type QuickCommand } from "./quickCommands";
import type { Variables } from "./topicVariables";

type Dialog =
  { kind: "pick" } | { kind: "new" | "edit" | "delete"; item: QuickCommand };

export function QuickWorkspace({
  commands,
  variables,
  online,
  favorites,
  draft,
  save,
  send,
  apply,
  favorite,
  tell,
}: {
  commands: QuickCommand[];
  variables: Variables;
  online: boolean;
  favorites: Favorite[];
  draft: FavoriteDraft;
  save: (items: QuickCommand[]) => Promise<void>;
  send: (item: QuickCommand) => Promise<void>;
  apply: (item: QuickCommand) => void;
  favorite: (item: FavoriteDraft) => void;
  tell: (message: string) => void;
}) {
  const { t } = useTranslation();
  const [dialog, open] = useState<Dialog | null>(null);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  function close() {
    open(null);
    setError("");
  }
  return (
    <>
      <QuickPanel
        commands={commands}
        variables={variables}
        online={online}
        send={send}
        reorder={(items) =>
          void save(items).catch((e) => tell(`排序失败：${String(e)}`))
        }
        action={(kind, item) => {
          if (kind === "pick") return open({ kind });
          if (kind === "new" || kind === "draft")
            return open({
              kind: "new",
              item: newCommand(kind === "draft" ? draft : undefined),
            });
          if (!item) return;
          if (kind === "apply") return apply(item);
          if (kind === "favorite") {
            const { name, topic, payload, format, qos, retain } = item;
            return favorite({ name, topic, payload, format, qos, retain });
          }
          if (kind === "copy")
            return open({
              kind: "new",
              item: newCommand({ ...item, name: `${item.name} 副本` }),
            });
          open({ kind, item });
        }}
      />
      {dialog &&
        createPortal(
          dialog.kind === "pick" ? (
            <QuickPicker
              favorites={favorites}
              close={close}
              save={(items) => save([...commands, ...items.map(newCommand)])}
            />
          ) : dialog.kind === "delete" ? (
            <Modal title={t("auto.4278642d97", { defaultValue: '删除快捷指令' })} close={() => !deleting && close()}>
              <p>确定删除「{dialog.item.name}」？收藏夹中的内容会保留。</p>
              {error && <p role="alert">{error}</p>}
              <footer>
                <button
                  className="btn"
                  disabled={deleting}
                  onClick={dismissModal}
                >
                  {t("auto.4d0b4688c7", { defaultValue: '取消' })}
                </button>
                <button
                  className="btn red"
                  disabled={deleting}
                  onClick={async () => {
                    setDeleting(true);
                    try {
                      await save(
                        commands.filter((c) => c.id !== dialog.item.id),
                      );
                      close();
                    } catch (e) {
                      setError(String(e));
                    } finally {
                      setDeleting(false);
                    }
                  }}
                >
                  {t("auto.3c06abe116", { defaultValue: '确认删除' })}
                </button>
              </footer>
            </Modal>
          ) : (
            <QuickEditor
              initial={dialog.item}
              variables={variables}
              title={dialog.kind === "edit" ? "编辑快捷指令" : "新建快捷指令"}
              close={close}
              save={(item) =>
                save(
                  dialog.kind === "edit"
                    ? commands.map((c) => (c.id === item.id ? item : c))
                    : [...commands, item],
                )
              }
            />
          ),
          document.body,
        )}
    </>
  );
}
