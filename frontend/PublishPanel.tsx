import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Send,
  Zap,
  Check,
  LoaderCircle,
  Braces,
  X,
  History,
  Star,
  Bookmark,
  Clock,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Editor } from "./Editor";
import {
  TemplateInsertMenu,
  TemplatePreviewBox,
  TemplatePreviewButton,
  TemplateToggleLabel,
} from "./TemplateControls";
import {
  detectDynamicVariables,
  supportsPayloadTemplate,
  templateCounter,
  templateSourceKey,
} from "./payloadTemplate";

import { type PayloadFormat } from "./payload";

import { useSideDetail } from "./SideDetail";

import { type FavoriteDraft } from "./Favorites";

import { type Favorite } from "./desktop";
import { PublishActions, usePublishLayout } from "./PublishLayout";

import { type QuickCommand } from "./quickCommands";
import { QuickWorkspace } from "./QuickWorkspace";

import { shortcutHint } from "./shortcuts";

import i18n, { tr } from "./i18n";
import { Connection } from "./workspace";
import { Icon } from "./Icon";
import type { useDrafts } from "./useDrafts";
import type { usePublish } from "./usePublish";
type Props = {
  hidden?: boolean;
  publishFolded: boolean;
  layout: ReturnType<typeof usePublishLayout>;
  c: Connection;
  maximized: boolean;
  applyFavorite: (favorite: Favorite | QuickCommand) => void;
  setFavoriteDraft: (draft: FavoriteDraft | null) => void;
  tell: (message: string) => void;
  side: ReturnType<typeof useSideDetail>;
  split: boolean;
  macPlatform: boolean;
  openHistory: () => Promise<void>;
  setFavoritesOpen: (value: boolean) => void;
  favoriteFromComposer: () => void;
  drafts: ReturnType<typeof useDrafts>;
  publisher: ReturnType<typeof usePublish>;
};

export function PublishPanel({
  hidden = false,
  publishFolded,
  layout,
  c,
  maximized,
  applyFavorite,
  setFavoriteDraft,
  tell,
  side,
  split,
  macPlatform,
  openHistory,
  setFavoritesOpen,
  favoriteFromComposer,
  drafts,
  publisher,
}: Props) {
  const { t } = useTranslation();
  const { patch, undoFill } = drafts;
  const {
    send,
    payloadSize,
    toggleQuick,
    quickOpen,
    topicInput,
    emptyTopic,
    target,
    availableFavorites,
    saveCommands,
    sendQuick,
    editorRef,
    editorVersion,
    dismissedTemplateHint,
    setDismissedTemplateHint,
    templatePreviewOpen,
    setTemplatePreviewOpen,
    format,
    currentScheduled,
    setScheduledOpen,
    nextScheduledAt,
    draftSaved,
    sendState,
  } = publisher;
  return (
    <section
      className="panel publish"
      aria-label={t("ui.publishMessage")}
      hidden={hidden}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
      onKeyDownCapture={(event) => {
        if (hidden || publishFolded || !event.currentTarget.contains(event.target as Node)) return;
        if (
          (event.ctrlKey || event.metaKey) &&
          event.key === "Enter" &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) send();
        }
      }}
    >
      {publishFolded && (
        <div className="publish-summary">
          <button
            aria-label={tr("展开发送区")}
            aria-expanded={false}
            onClick={() => layout.change("normal")}
          >
            <ChevronUp />
            {t("ui.publishMessage")}
            <code>{c.target}</code>
            <small>
              {c.format} · {payloadSize}
            </small>
          </button>
          <button
            className="quick-toggle"
            aria-label={tr("快捷指令")}
            title={tr("快捷指令")}
            onClick={() => {
              layout.change("normal");
              toggleQuick(true);
            }}
          >
            <Zap />
            <span>{tr("快捷")}</span>
          </button>
        </div>
      )}
      <header>
        <Icon title={tr("折叠发送区")} onClick={() => layout.change("folded")}>
          <ChevronDown />
        </Icon>
        <Icon
          title={maximized ? tr("还原发送区") : tr("最大化发送区")}
          onClick={() => layout.change(maximized ? "normal" : "maximized")}
        >
          {maximized ? <Minimize2 /> : <Maximize2 />}
        </Icon>
        <button
          className="quick-toggle"
          aria-expanded={quickOpen}
          aria-label={tr("快捷指令")}
          title={tr("快捷指令")}
          onClick={() => toggleQuick(!quickOpen)}
        >
          <Zap />
          <span>{tr("快捷")}</span>
        </button>
        <label className="topic">
          <span>Topic</span>
          <input
            ref={topicInput}
            placeholder={tr("请输入发布主题")}
            aria-invalid={emptyTopic}
            aria-describedby={emptyTopic ? "topic-error" : undefined}
            aria-label={tr("发布主题")}
            value={c.target}
            onChange={(e) =>
              patch({
                target: e.target.value,
                literalTopic: c.literalTopic && e.target.value.includes("${"),
              })
            }
          />
        </label>
        <label>
          QoS
          <select value={c.qos} onChange={(e) => patch({ qos: +e.target.value })}>
            {[0, 1, 2].map((q) => (
              <option key={q}>{q}</option>
            ))}
          </select>
        </label>
        <label
          className="retain-control"
          title={tr("开启后，服务器会保留该主题的最后一条消息。发送空消息可清除保留消息。")}
        >
          Retain
          <input
            type="checkbox"
            role="switch"
            checked={c.retain}
            onChange={(e) => patch({ retain: e.target.checked })}
          />
        </label>
      </header>
      {emptyTopic && (
        <div id="topic-error" className="topic-preview variable-error" role="alert">
          {tr("请输入发布主题")}
        </div>
      )}
      {c.target.includes("${") && (
        <div
          className={`topic-preview ${target.error ? "variable-error" : ""}`}
          title={target.error ?? target.topic}
        >
          {target.error ?? tr("实际主题 {{topic}}", { topic: target.topic })}
        </div>
      )}
      {quickOpen && (
        <QuickWorkspace
          key={`quick-${c.id}`}
          commands={c.quickCommands}
          variables={c.variables}
          clientId={c.client}
          online={c.online}
          favorites={availableFavorites}
          draft={{
            topic: c.target,
            literalTopic: c.literalTopic,
            payload: c.body,
            payloadTemplate: c.payloadTemplate,
            format: c.format,
            qos: c.qos,
            retain: c.retain,
          }}
          save={saveCommands}
          send={sendQuick}
          apply={applyFavorite}
          favorite={setFavoriteDraft}
          tell={tell}
        />
      )}
      <Editor
        ref={editorRef}
        key={c.id + ":" + editorVersion}
        focusOnMount={!!undoFill}
        value={c.body}
        structured={c.format === "JSON"}
        templateEnabled={c.payloadTemplate && supportsPayloadTemplate(c.format)}
        variables={c.variables}
        clientId={c.client}
        onChange={(body) => patch({ body })}
      />
      {!c.payloadTemplate &&
        supportsPayloadTemplate(c.format) &&
        (() => {
          const detected = detectDynamicVariables(c.body, c.format, c.variables);
          const sig = `${c.id}:${detected.join(",")}`;
          if (!detected.length || dismissedTemplateHint === sig) return null;
          return (
            <div className="template-hint-bar" role="status">
              <span>
                {tr("检测到动态变量")} <code>{detected.join(" ")}</code>
              </span>
              <span className="grow" />
              <button
                type="button"
                className="template-hint-action"
                onClick={() => patch({ payloadTemplate: true })}
              >
                {tr("一键开启")}
              </button>
              <button
                type="button"
                className="icon"
                title={tr("忽略提示")}
                aria-label={tr("忽略提示")}
                onClick={() => setDismissedTemplateHint(sig)}
              >
                <X size={13} />
              </button>
            </div>
          );
        })()}
      {templatePreviewOpen && c.payloadTemplate && supportsPayloadTemplate(c.format) && (
        <TemplatePreviewBox
          template={c.body}
          format={c.format}
          variables={c.variables}
          clientId={c.client}
          nextSeq={templateCounter.peek(templateSourceKey(c.id, "composer"))}
          onClose={() => setTemplatePreviewOpen(false)}
        />
      )}
      <footer>
        <select
          aria-label={tr("消息格式")}
          value={c.format}
          onChange={(e) => {
            const next = e.target.value as PayloadFormat;
            const prevSupported = supportsPayloadTemplate(c.format);
            const nextSupported = supportsPayloadTemplate(next);
            patch({ format: next });
            if (c.payloadTemplate && prevSupported && !nextSupported) {
              setTemplatePreviewOpen(false);
              tell(tr("HEX/Base64 暂不支持动态变量，当前按原始字节处理；切回 Text/JSON 后恢复"));
            } else if (c.payloadTemplate && !prevSupported && nextSupported) {
              tell(tr("已恢复动态变量解析"));
            }
          }}
        >
          <option>JSON</option>
          <option>Text</option>
          <option value="Hex">HEX</option>
          <option>Base64</option>
        </select>
        <TemplateToggleLabel
          format={c.format}
          checked={c.payloadTemplate}
          onChange={(enabled) => {
            patch({ payloadTemplate: enabled });
            if (!enabled) setTemplatePreviewOpen(false);
          }}
        />
        {c.payloadTemplate && supportsPayloadTemplate(c.format) && (
          <>
            <TemplateInsertMenu
              variables={c.variables}
              onInsert={(expr) => editorRef.current?.insertText(expr)}
            />
            <TemplatePreviewButton
              open={templatePreviewOpen}
              onClick={() => setTemplatePreviewOpen((v) => !v)}
            />
          </>
        )}
        <PublishActions
          compact={
            side.available - (split ? side.width + 12 : 0) <
            (c.payloadTemplate ? 870 : 655) + (i18n.language === "en-US" ? 140 : 0)
          }
        >
          {c.format === "JSON" && (
            <button
              onClick={format}
              title={`${tr("格式化")} (${shortcutHint("formatJson", macPlatform)})`}
            >
              <Braces />
              {tr("格式化")}
            </button>
          )}
          <em className="publish-divider" />
          <button onClick={() => void openHistory()}>
            <History />
            {tr("历史")}
          </button>
          <button
            className={currentScheduled.length > 0 ? "scheduled-running" : ""}
            onClick={() => setScheduledOpen(true)}
            title={
              currentScheduled.length > 0
                ? c.online
                  ? nextScheduledAt
                    ? tr("{{count}} 个定时任务运行中，下次 {{time}}", {
                        count: currentScheduled.length,
                        time: new Date(nextScheduledAt).toLocaleTimeString(
                          i18n.language === "en-US" ? "en-US" : "zh-CN",
                          { hour12: false },
                        ),
                      })
                    : tr("{{count}} 个定时任务运行中", {
                        count: currentScheduled.length,
                      })
                  : tr("{{count}} 个定时任务等待连接后运行", {
                      count: currentScheduled.length,
                    })
                : undefined
            }
          >
            <Clock />
            {tr("定时")}
            {currentScheduled.length > 0 && ` (${currentScheduled.length})`}
          </button>
          <button onClick={() => setFavoritesOpen(true)}>
            <Bookmark />
            {tr("收藏夹")}
            <small>{availableFavorites.length}</small>
          </button>
          <div className="grow" />
          <button
            className="save-draft"
            aria-label={tr("收藏")}
            onClick={favoriteFromComposer}
            title={`${draftSaved ? tr("已收藏") : tr("收藏")} (${shortcutHint("favorite", macPlatform)})`}
          >
            <Star fill={draftSaved ? "currentColor" : "none"} />
            <span>{tr("收藏")}</span>
          </button>
        </PublishActions>
        <small>{payloadSize}</small>
        <button
          className="primary btn"
          aria-label={t("ui.send")}
          onClick={send}
          disabled={!c.online}
        >
          {sendState === "sent" ? <Check /> : sendState === "pending" ? <LoaderCircle /> : <Send />}
          <span aria-live="polite">
            {sendState === "sent"
              ? tr("已发送")
              : sendState === "pending"
                ? tr("发送中")
                : tr("发送")}
          </span>
          <kbd>{macPlatform ? "⌘ ↵" : "Ctrl ↵"}</kbd>
        </button>
      </footer>
    </section>
  );
}
