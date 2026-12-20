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

export type FavoriteDraft = Pick<
  Favorite,
  "topic" | "payload" | "qos" | "retain" | "format"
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
    <Modal title={t("auto.f699e2d0a4", { defaultValue: '保存收藏' })} close={close} className="favorite-dialog">
      <form onSubmit={submit}>
        <label>
          {t("auto.b0630ec2f6", { defaultValue: '收藏名称' })}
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
          aria-label={t("auto.ad466f8800", { defaultValue: '收藏范围' })}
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
              {t("auto.564f2b71ae", { defaultValue: '当前连接' })}
              <small>{connectionName || "未选择连接"}</small>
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
              {t("auto.04ea4ad890", { defaultValue: '全局收藏' })}
              <small>所有连接可用</small>
            </span>
          </label>
        </div>
        <div className="favorite-preview">
          <div className="favorite-preview-heading">
            <span>Topic</span>
            <code title={draft.topic}>{draft.topic}</code>
          </div>
          <pre>{draft.payload || "（空 Payload）"}</pre>
          <div className="favorite-meta">
            <span>QoS {draft.qos}</span>
            {draft.retain && <span>Retain</span>}
            <span>{draft.format}</span>
          </div>
        </div>
        <footer>
          <button type="button" className="btn" onClick={dismissModal}>
            {t("auto.4d0b4688c7", { defaultValue: '取消' })}
          </button>
          <button className="primary btn" disabled={saving}>
            <Star />
            {saving ? "保存中…" : "保存收藏"}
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
    return error ?? `实际主题 ${topic}`;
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
    <Modal title={t("auto.e6f497d8b4", { defaultValue: '收藏夹' })} close={close} className="favorites-dialog">
      <div className="favorite-toolbar">
        <div className="tabs favorite-tabs" role="tablist" aria-label={t("auto.ad466f8800", { defaultValue: '收藏范围' })}>
          <button
            role="tab"
            aria-selected={tab === "all"}
            className={tab === "all" ? "picked" : ""}
            onClick={() => setTab("all")}
          >
            全部 <small>{allList.length}</small>
          </button>
          <button
            role="tab"
            aria-selected={tab === "current"}
            className={tab === "current" ? "picked" : ""}
            onClick={() => setTab("current")}
          >
            当前连接 <small>{currentList.length}</small>
          </button>
          <button
            role="tab"
            aria-selected={tab === "global"}
            className={tab === "global" ? "picked" : ""}
            onClick={() => setTab("global")}
          >
            全局 <small>{globalList.length}</small>
          </button>
        </div>
        <label className="search favorite-search">
          <Search />
          <input
            type="search"
            aria-label={t("auto.360be80fff", { defaultValue: '搜索收藏' })}
            placeholder={t("auto.360be80fff", { defaultValue: '搜索收藏' })}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      <p className="favorite-scope-note">
        {tab === "all"
          ? "当前连接与全局收藏"
          : tab === "current"
            ? `仅显示「${currentName}」的收藏`
            : "全局收藏可在任意连接中回填"}
      </p>
      <div className="favorite-list">
        {!list.length && (
          <div className="favorite-empty">
            {query
              ? "没有匹配的收藏"
              : tab === "all"
                ? "暂无收藏。在发布区或消息详情点击「收藏」保存。"
                : tab === "current"
                  ? "当前连接暂无收藏。在发布区或消息详情点击「收藏」保存。"
                  : "暂无全局收藏。保存收藏时可选择全局。"}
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
                  aria-label={t("auto.b0630ec2f6", { defaultValue: '收藏名称' })}
                  placeholder={favorite.topic}
                  value={rename}
                  onChange={(event) => setRename(event.target.value)}
                />
                <button
                  className="primary btn"
                  disabled={busy === favorite.id}
                >
                  {t("auto.fadf24dbc5", { defaultValue: '保存' })}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setRenamingId("")}
                >
                  {t("auto.4d0b4688c7", { defaultValue: '取消' })}
                </button>
              </form>
            ) : (
              <>
                <button
                  className="favorite-main"
                  title={t("auto.c0450a35f9", { defaultValue: '填入发布区' })}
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
                          {favorite.profileId ? "当前连接" : "全局"}
                        </span>
                      )}
                      <span>QoS {favorite.qos}</span>
                      {favorite.retain && <span>Retain</span>}
                      <span>{favorite.format}</span>
                    </span>
                  </span>
                  <code title={favorite.topic}>{favorite.topic}</code>
                  {favorite.topic.includes("${") && (
                    <code>{topicPreview(favorite.topic)}</code>
                  )}
                  <span className="favorite-payload" title={favorite.payload}>
                    {favorite.payload || "（空 Payload）"}
                  </span>
                </button>
                <div className="favorite-actions">
                  <button
                    className="favorite-send"
                    disabled={!!sending || !!busy || !currentId}
                    title={`通过「${currentName}」直接发送`}
                    onClick={() => void send(favorite)}
                  >
                    <Send /> {sending === favorite.id ? "发送中…" : "直接发送"}
                  </button>
                  <button disabled={!!busy || !currentId} onClick={() => void addQuick(favorite)}>
                    <Zap /> 添加到快捷
                  </button>
                  <button
                    onClick={() => {
                      setRenamingId(favorite.id);
                      setRename(favorite.name);
                      setDeletingId("");
                    }}
                  >
                    <Pencil /> 重命名
                  </button>
                  <button
                    disabled={busy === favorite.id || (!!favorite.profileId && !currentId)}
                    title={
                      favorite.profileId
                        ? `设为全局收藏`
                        : `移回当前连接「${currentName}」`
                    }
                    onClick={() =>
                      void change({
                        ...favorite,
                        profileId: favorite.profileId ? "" : currentId,
                      })
                    }
                  >
                    {favorite.profileId ? <Globe /> : <Server />}
                    {favorite.profileId ? "设为全局" : "移回当前连接"}
                  </button>
                  {deletingId === favorite.id ? (
                    <>
                      <button
                        className="red"
                        disabled={busy === favorite.id}
                        onClick={() => void erase(favorite.id)}
                      >
                        <Trash2 />
                        {busy === favorite.id ? "删除中…" : "确认删除"}
                      </button>
                      <button
                        disabled={busy === favorite.id}
                        onClick={() => setDeletingId("")}
                      >
                        {t("auto.4d0b4688c7", { defaultValue: '取消' })}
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
                      <Trash2 /> 删除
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
