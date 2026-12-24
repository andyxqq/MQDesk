import { useTranslation } from "react-i18next";
import { useState } from "react";
import {
  Globe,
  Pencil,
  Search,
  Send,
  Server,
  Star,
  Zap,
  Trash2,
} from "lucide-react";
import { previewTopic, type Variables } from "./topicVariables";
import { Modal, dismissModal } from "./Modal";
import type { Favorite } from "./desktop";
import { tr } from "./i18n";

export type FavoriteDraft = Pick<
  Favorite,
  "topic" | "payload" | "payloadTemplate" | "qos" | "retain" | "format"
> & { name?: string };

export function SaveFavoriteDialog({
  draft,
  connectionId,
  connectionName,
  note,
  save,
  close,
}: {
  draft: FavoriteDraft;
  connectionId: string;
  connectionName: string;
  note: React.ReactNode;
  save: (name: string, global: boolean) => Promise<boolean>;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(draft.name ?? "");
  const [global, setGlobal] = useState(false);
  const [saving, setSaving] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      if (await save(name, global)) close();
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal title={tr("保存收藏")} close={close} className="favorite-dialog">
      <form onSubmit={submit}>
        <label>
          {tr("收藏名称")}
          <input
            autoFocus
            value={name}
            placeholder={draft.topic}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div
          className="favorite-scope"
          role="radiogroup"
          aria-label={tr("收藏范围")}
        >
          <label>
            <input
              type="radio"
              name="favorite-scope"
              checked={!global}
              disabled={!connectionId}
              onChange={() => setGlobal(false)}
            />
            <span>
              {tr("当前连接")}
              <small>{connectionName || tr("未选择连接")}</small>
            </span>
          </label>
          <label>
            <input
              type="radio"
              name="favorite-scope"
              checked={global}
              onChange={() => setGlobal(true)}
            />
            <span>
              {tr("全局收藏")}
              <small>{tr("所有连接可用")}</small>
            </span>
          </label>
        </div>
        <div className="favorite-preview">
          <div className="favorite-preview-heading">
            <span>Topic</span>
            <code title={draft.topic}>{draft.topic}</code>
          </div>
          <pre>{draft.payload || tr("（空 Payload）")}</pre>
          <div className="favorite-meta">
            <span>QoS {draft.qos}</span>
            {draft.retain && <span>Retain</span>}
            <span>{draft.format}</span>
            {draft.payloadTemplate && (
              <span className="template-badge">{tr("动态变量")}</span>
            )}
          </div>
        </div>
        <footer>
          <button type="button" className="btn" onClick={dismissModal}>
            {tr("取消")}
          </button>
          <button className="primary btn" disabled={saving}>
            <Star />
            {saving ? tr("保存中…") : tr("保存收藏")}
          </button>
        </footer>
        {note}
      </form>
    </Modal>
  );
}

export function FavoritesDialog({
  favorites,
  currentId,
  currentName,
  note,
  apply,
  send,
  addQuick,
  sending,
  variables,
  update,
  remove,
  close,
}: {
  favorites: Favorite[];
  currentId: string;
  currentName: string;
  note: React.ReactNode;
  apply: (favorite: Favorite) => void;
  addQuick: (favorite: Favorite) => Promise<void>;
  send: (favorite: Favorite) => Promise<void>;
  sending: string;
  variables: Variables;
  update: (favorite: Favorite) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"all" | "current" | "global">("all");
  const [search, setSearch] = useState("");
  const [renamingId, setRenamingId] = useState("");
  const [rename, setRename] = useState("");
  const [deletingId, setDeletingId] = useState("");
  const [busy, setBusy] = useState("");
  const currentList = favorites.filter((item) => item.profileId === currentId);
  const globalList = favorites.filter((item) => !item.profileId);
  const allList = favorites.filter(
    (item) => item.profileId === currentId || !item.profileId,
  );
  const query = search.trim().toLowerCase();
  const activeList =
    tab === "all" ? allList : tab === "current" ? currentList : globalList;
  const list = activeList
    .filter(
      (item) =>
        !query ||
        [item.name, item.topic, item.payload].some((text) =>
          text.toLowerCase().includes(query),
        ),
    )
    .sort((a, b) => b.createdAt - a.createdAt);

  function topicPreview(template: string) {
    const { topic, error } = previewTopic(template, variables);
    return error ?? tr("实际主题 {{topic}}", { topic });
  }
  async function change(favorite: Favorite) {
    if (busy) return;
    setBusy(favorite.id);
    try {
      if (await update(favorite)) {
        setRenamingId("");
        setDeletingId("");
      }
    } finally {
      setBusy("");
    }
  }

  async function erase(id: string) {
    if (busy) return;
    setBusy(id);
    try {
      if (await remove(id)) setDeletingId("");
    } finally {
      setBusy("");
    }
  }

  return (
    <Modal title={tr("收藏夹")} close={close} className="favorites-dialog">
      <div className="favorite-toolbar">
        <div className="tabs favorite-tabs" role="tablist" aria-label={tr("收藏范围")}>
          <button
            role="tab"
            aria-selected={tab === "all"}
            className={tab === "all" ? "picked" : ""}
            onClick={() => setTab("all")}
          >
            {tr("全部")} <small>{allList.length}</small>
          </button>
          <button
            role="tab"
            aria-selected={tab === "current"}
            className={tab === "current" ? "picked" : ""}
            onClick={() => setTab("current")}
          >
            {tr("当前连接")} <small>{currentList.length}</small>
          </button>
          <button
            role="tab"
            aria-selected={tab === "global"}
            className={tab === "global" ? "picked" : ""}
            onClick={() => setTab("global")}
          >
            {tr("全局")} <small>{globalList.length}</small>
          </button>
        </div>
        <label className="search favorite-search">
          <Search />
          <input
            type="search"
            aria-label={tr("搜索收藏")}
            placeholder={tr("搜索收藏")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      <p className="favorite-scope-note">
        {tab === "all"
          ? tr("当前连接与全局收藏")
          : tab === "current"
            ? tr("仅显示「{{name}}」的收藏", { name: currentName })
            : tr("全局收藏可在任意连接中回填")}
      </p>
      <div className="favorite-list">
        {!list.length && (
          <div className="favorite-empty">
            {query
              ? tr("没有匹配的收藏")
              : tab === "all"
                ? tr("暂无收藏。在发布区或消息详情点击「收藏」保存。")
                : tab === "current"
                  ? tr("当前连接暂无收藏。在发布区或消息详情点击「收藏」保存。")
                  : tr("暂无全局收藏。保存收藏时可选择全局。")}
          </div>
        )}
        {list.map((favorite) => (
          <div
            key={favorite.id}
            className="favorite-row"
            data-favorite-id={favorite.id}
          >
            {renamingId === favorite.id ? (
              <form
                className="favorite-rename"
                onSubmit={(event) => {
                  event.preventDefault();
                  void change({ ...favorite, name: rename });
                }}
              >
                <input
                  autoFocus
                  aria-label={tr("收藏名称")}
                  placeholder={favorite.topic}
                  value={rename}
                  onChange={(event) => setRename(event.target.value)}
                />
                <button
                  className="primary btn"
                  disabled={busy === favorite.id}
                >
                  {tr("保存")}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setRenamingId("")}
                >
                  {tr("取消")}
                </button>
              </form>
            ) : (
              <>
                <button
                  className="favorite-main"
                  title={tr("填入发布区")}
                  onClick={() => {
                    apply(favorite);
                    close();
                  }}
                >
                  <span className="favorite-title">
                    <Star />
                    <strong>{favorite.name}</strong>
                    <span className="favorite-meta">
                      {tab === "all" && (
                        <span
                          className={`favorite-scope-tag ${
                            favorite.profileId ? "current" : "global"
                          }`}
                        >
                          {favorite.profileId ? tr("当前连接") : tr("全局")}
                        </span>
                      )}
                      <span>QoS {favorite.qos}</span>
                      {favorite.retain && <span>Retain</span>}
                      <span>{favorite.format}</span>
                      {favorite.payloadTemplate && (
                        <span className="template-badge">{tr("动态变量")}</span>
                      )}
                    </span>
                  </span>
                  <code title={favorite.topic}>{favorite.topic}</code>
                  {favorite.topic.includes("${") && (
                    <code>{topicPreview(favorite.topic)}</code>
                  )}
                  <span className="favorite-payload" title={favorite.payload}>
                    {favorite.payload || tr("（空 Payload）")}
                  </span>
                </button>
                <div className="favorite-actions">
                  <button
                    className="favorite-send"
                    disabled={!!sending || !!busy || !currentId}
                    title={tr("通过「{{name}}」直接发送", { name: currentName })}
                    onClick={() => void send(favorite)}
                  >
                    <Send /> {sending === favorite.id ? tr("发送中…") : tr("直接发送")}
                  </button>
                  <button disabled={!!busy || !currentId} onClick={() => void addQuick(favorite)}>
                    <Zap /> {tr("添加到快捷")}
                  </button>
                  <button
                    onClick={() => {
                      setRenamingId(favorite.id);
                      setRename(favorite.name);
                      setDeletingId("");
                    }}
                  >
                    <Pencil /> {tr("重命名")}
                  </button>
                  <button
                    disabled={busy === favorite.id || (!!favorite.profileId && !currentId)}
                    title={
                      favorite.profileId
                        ? tr("设为全局收藏")
                        : tr("移回当前连接「{{name}}」", { name: currentName })
                    }
                    onClick={() =>
                      void change({
                        ...favorite,
                        profileId: favorite.profileId ? "" : currentId,
                      })
                    }
                  >
                    {favorite.profileId ? <Globe /> : <Server />}
                    {favorite.profileId ? tr("设为全局") : tr("移回当前连接")}
                  </button>
                  {deletingId === favorite.id ? (
                    <>
                      <button
                        className="red"
                        disabled={busy === favorite.id}
                        onClick={() => void erase(favorite.id)}
                      >
                        <Trash2 />
                        {busy === favorite.id ? tr("删除中…") : tr("确认删除")}
                      </button>
                      <button
                        disabled={busy === favorite.id}
                        onClick={() => setDeletingId("")}
                      >
                        {tr("取消")}
                      </button>
                    </>
                  ) : (
                    <button
                      className="red"
                      onClick={() => {
                        setDeletingId(favorite.id);
                        setRenamingId("");
                      }}
                    >
                      <Trash2 /> {tr("删除")}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        ))}
      </div>
      {note}
    </Modal>
  );
}
