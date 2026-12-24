import { useTranslation } from "react-i18next";
import { binaryInput, type PayloadFormat } from "./payload";
import {
  supportsPayloadTemplate,
  validateTemplateSyntax,
} from "./payloadTemplate";
import {
  TemplateInsertMenu,
  TemplatePreviewBox,
  TemplatePreviewButton,
  TemplateToggleLabel,
} from "./TemplateControls";
import { useEffect, useRef, useState } from "react";
import { Pencil, Play, Plus, Trash2 } from "lucide-react";
import { previewTopic, resolveTopic, type Variables } from "./topicVariables";
import { Modal, dismissModal } from "./Modal";
import {
  deleteLocalScheduledTask,
  deleteScheduledTask,
  loadScheduledTasks,
  MAX_SCHEDULED_INTERVAL_MS,
  MIN_SCHEDULED_INTERVAL_MS,
  runScheduledTask,
  saveLocalScheduledTask,
  saveScheduledTask,
  type ScheduledPublish,
  type ScheduledTask,
} from "./desktop";
import i18n, { tr } from "./i18n";

type Draft = Pick<
  ScheduledPublish,
  "topic" | "payload" | "payloadTemplate" | "format" | "qos" | "retain"
>;

function stamp(ms: number) {
  if (!ms) return "";
  return new Date(ms).toLocaleTimeString(
    i18n.language === "en-US" ? "en-US" : "zh-CN",
    {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    },
  );
}

function intervalLabel(ms: number) {
  if (ms % 60_000 === 0)
    return tr("{{minutes}} 分钟", { minutes: ms / 60_000 });
  if (ms % 1000 === 0) return tr("{{seconds}} 秒", { seconds: ms / 1000 });
  return tr("{{ms}} 毫秒", { ms });
}

export function ScheduledDialog({
  profileId,
  profileName,
  variables,
  clientId,
  real,
  online,
  draft,
  simTasks,
  refreshSim,
  runSimNow,
  note,
  tell,
  close,
  onChange,
}: {
  profileId: string;
  profileName: string;
  variables: Variables;
  clientId: string;
  real: boolean;
  online: boolean;
  draft: Draft;
  simTasks: ScheduledTask[];
  refreshSim: () => void;
  runSimNow: (task: ScheduledPublish) => void;
  note: React.ReactNode;
  tell: (message: string) => void;
  close: () => void;
  onChange?: () => void;
}) {
  const { t } = useTranslation();
  const [realTasks, setRealTasks] = useState<ScheduledTask[]>([]);
  const [realLoading, setRealLoading] = useState(real);
  const [editingId, setEditingId] = useState("");
  const [name, setName] = useState("");
  const [topic, setTopic] = useState(draft.topic);
  const preview = previewTopic(topic.trim(), variables);
  const [payload, setPayload] = useState(draft.payload);
  const [payloadTemplate, setPayloadTemplate] = useState(
    draft.payloadTemplate === true,
  );
  const [previewOpen, setPreviewOpen] = useState(false);
  const payloadRef = useRef<HTMLTextAreaElement>(null);
  const [format, setFormat] = useState<PayloadFormat>(draft.format);
  const [qos, setQos] = useState(draft.qos);
  const [retain, setRetain] = useState(draft.retain);
  const [interval, setIntervalSeconds] = useState("60");
  const [busy, setBusy] = useState("");
  const tasks = real ? realTasks : simTasks;
  const templateActive =
    payloadTemplate && supportsPayloadTemplate(format);

  function insertVariable(expr: string) {
    const el = payloadRef.current;
    if (!el) {
      setPayload((prev) => prev + expr);
      return;
    }
    const start = el.selectionStart ?? payload.length;
    const end = el.selectionEnd ?? start;
    setPayload(payload.slice(0, start) + expr + payload.slice(end));
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + expr.length, start + expr.length);
    });
  }

  async function reloadReal() {
    try {
      setRealTasks(await loadScheduledTasks(profileId));
    } catch (error) {
      tell(tr("读取定时任务失败：{{error}}", { error: String(error) }));
    } finally {
      setRealLoading(false);
      onChange?.();
    }
  }

  useEffect(() => {
    if (real) void reloadReal();
  }, [real, profileId]);

  function resetForm() {
    setEditingId("");
    setName("");
    setTopic(draft.topic);
    setPayload(draft.payload);
    setPayloadTemplate(draft.payloadTemplate === true);
    setPreviewOpen(false);
    setFormat(draft.format);
    setQos(draft.qos);
    setRetain(draft.retain);
    setIntervalSeconds("60");
  }

  function edit(task: ScheduledTask) {
    setEditingId(task.id);
    setName(task.name);
    setTopic(task.topic);
    setPayload(task.payload);
    setPayloadTemplate(task.payloadTemplate === true);
    setPreviewOpen(false);
    setFormat(task.format);
    setQos(task.qos);
    setRetain(task.retain);
    setIntervalSeconds(String(task.intervalMs / 1000));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmedTopic = topic.trim();
    if (preview.error) return tell(preview.error);
    try {
      binaryInput(format, payload);
    } catch (error) {
      return tell((error as Error).message);
    }
    if (templateActive) {
      try {
        validateTemplateSyntax(format, payload);
      } catch (error) {
        return tell(error instanceof Error ? error.message : String(error));
      }
    } else if (format === "JSON") {
      try {
        JSON.parse(payload);
      } catch {
        return tell(
          tr("JSON 格式有误，请检查后保存"),
        );
      }
    }
    const seconds = Number(interval);
    const intervalMs = Math.round(seconds * 1000);
    if (
      !Number.isFinite(seconds) ||
      intervalMs < MIN_SCHEDULED_INTERVAL_MS ||
      intervalMs > MAX_SCHEDULED_INTERVAL_MS
    )
      return tell(
        tr("间隔必须在 0.1 秒到 24 小时之间"),
      );
    const existing = tasks.find((task) => task.id === editingId);
    const now = Date.now();
    const task: ScheduledPublish = {
      id: existing?.id || crypto.randomUUID(),
      profileId,
      name: name.trim() || trimmedTopic,
      topic: trimmedTopic,
      payload,
      payloadTemplate,
      format,
      qos,
      retain,
      intervalMs,
      enabled: existing?.enabled ?? true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    setBusy("save");
    try {
      if (real) {
        await saveScheduledTask(task);
        await reloadReal();
      } else {
        saveLocalScheduledTask(task);
        refreshSim();
      }
      resetForm();
      tell(existing ? tr("定时任务已更新") : tr("定时任务已创建"));
    } catch (error) {
      tell(tr("保存定时任务失败：{{error}}", { error: String(error) }));
    } finally {
      setBusy("");
    }
  }

  async function toggle(task: ScheduledTask) {
    if (busy) return;
    setBusy(`toggle:${task.id}`);
    try {
      if (!task.enabled) resolveTopic(task.topic, variables);
      if (real) {
        await saveScheduledTask({
          ...task,
          enabled: !task.enabled,
          updatedAt: Date.now(),
        });
        await reloadReal();
      } else {
        saveLocalScheduledTask({ ...task, enabled: !task.enabled });
        refreshSim();
      }
    } catch (error) {
      tell(tr("更新定时任务失败：{{error}}", { error: String(error) }));
    } finally {
      setBusy("");
    }
  }

  async function remove(task: ScheduledTask) {
    if (busy) return;
    setBusy(`delete:${task.id}`);
    try {
      if (real) {
        await deleteScheduledTask(task.id);
        await reloadReal();
      } else {
        deleteLocalScheduledTask(task.id);
        refreshSim();
      }
      if (editingId === task.id) resetForm();
      tell(tr("定时任务已删除"));
    } catch (error) {
      tell(tr("删除定时任务失败：{{error}}", { error: String(error) }));
    } finally {
      setBusy("");
    }
  }

  async function run(task: ScheduledTask) {
    if (busy) return;
    if (!online)
      return tell(tr("MQTT 连接已断开"));
    setBusy(`run:${task.id}`);
    try {
      if (real) {
        await runScheduledTask(task.id);
        await reloadReal();
        tell(tr("已立即发送"));
      } else {
        runSimNow(task);
        tell(tr("已立即发送"));
      }
    } catch (error) {
      tell(tr("立即发送失败：{{error}}", { error: String(error) }));
    } finally {
      setBusy("");
    }
  }

  return (
    <Modal
      title={tr("定时发布")}
      close={close}
      className="scheduled-dialog"
    >
      <form className="scheduled-form" onSubmit={save}>
        <div className="scheduled-heading">
          <strong>{profileName || tr("未选择连接")}</strong>
          <span>{online ? tr("已连接") : tr("未连接")}</span>
        </div>
        <div className="scheduled-fields">
          <label>
            {tr("任务名称")}
            <input
              value={name}
              placeholder={topic || tr("可选")}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            Topic
            <input
              autoFocus
              value={topic}
              placeholder="device/01/up"
              onChange={(event) => setTopic(event.target.value)}
            />
            {topic.includes("${") && (
              <small>
                {preview.error ??
                  tr("实际主题 {{topic}}", { topic: preview.topic })}
              </small>
            )}
          </label>
          <label className="scheduled-payload">
            Payload
            <textarea
              ref={payloadRef}
              value={payload}
              rows={3}
              placeholder='{"temperature": 25}'
              onChange={(event) => setPayload(event.target.value)}
            />
          </label>
          <div className="quick-bar">
            <TemplateToggleLabel
              format={format}
              checked={payloadTemplate}
              onChange={setPayloadTemplate}
            />
            {templateActive && (
              <>
                <TemplateInsertMenu
                  variables={variables}
                  onInsert={insertVariable}
                  direction="down"
                />
                <TemplatePreviewButton
                  open={previewOpen}
                  onClick={() => setPreviewOpen((v) => !v)}
                />
              </>
            )}
            {!supportsPayloadTemplate(format) && payloadTemplate && (
              <span className="template-badge paused">
                {tr("HEX/Base64 暂不支持动态变量")}
              </span>
            )}
          </div>
          {previewOpen && templateActive && (
            <TemplatePreviewBox
              compact
              template={payload}
              format={format}
              variables={variables}
              clientId={clientId}
              nextSeq={1}
              onClose={() => setPreviewOpen(false)}
            />
          )}
          <div className="scheduled-options">
            <label>
              {tr("间隔（秒）")}
              <input
                type="number"
                min="0.1"
                max="86400"
                step="0.1"
                value={interval}
                onChange={(event) => setIntervalSeconds(event.target.value)}
              />
            </label>
            <label>
              {tr("格式")}
              <select
                value={format}
                onChange={(event) =>
                  setFormat(event.target.value as PayloadFormat)
                }
              >
                <option value="JSON">JSON</option>
                <option value="Text">Text</option>
                <option value="Hex">HEX</option>
                <option>Base64</option>
              </select>
            </label>
            <label>
              QoS
              <select
                value={qos}
                onChange={(event) => setQos(Number(event.target.value))}
              >
                {[0, 1, 2].map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="scheduled-retain">
              Retain
              <input
                type="checkbox"
                checked={retain}
                onChange={(event) => setRetain(event.target.checked)}
              />
            </label>
          </div>
        </div>
        <div className="scheduled-form-actions">
          {editingId && (
            <button type="button" className="btn" onClick={resetForm}>
              {tr("取消编辑")}
            </button>
          )}
          <button className="primary btn" disabled={busy === "save"}>
            <Plus />
            {editingId ? tr("保存修改") : tr("添加定时任务")}
          </button>
        </div>
      </form>
      <div className="scheduled-list">
        {real && realLoading ? (
          <p className="scheduled-empty">
            {tr("加载中…")}
          </p>
        ) : !tasks.length ? (
          <p className="scheduled-empty">
            {tr("暂无定时任务")}
          </p>
        ) : (
          tasks.map((task) => (
            <article
              key={task.id}
              className={`scheduled-task${task.enabled ? "" : " disabled"}`}
            >
              <div className="scheduled-task-main">
                <div className="scheduled-task-title">
                  <strong title={task.topic}>{task.name}</strong>
                  <code title={task.topic}>{task.topic}</code>
                  <span>{intervalLabel(task.intervalMs)}</span>
                </div>
                <pre>{task.payload || tr("（空 Payload）")}</pre>
                <div className="scheduled-task-meta">
                  <span>{task.format}</span>
                  {task.payloadTemplate && (
                    <span className="template-badge">{tr("动态变量")}</span>
                  )}
                  <span>QoS {task.qos}</span>
                  {task.retain && <span>Retain</span>}
                  <span>{task.enabled ? tr("已启用") : tr("已停用")}</span>
                  {task.enabled && online && task.nextRun > 0 && (
                    <span>
                      {tr("下次 {{time}}", { time: stamp(task.nextRun) })}
                    </span>
                  )}
                  {task.lastRun > 0 && (
                    <span>
                      {tr("上次 {{time}}", { time: stamp(task.lastRun) })}
                    </span>
                  )}
                  {task.lastError && (
                    <span className="scheduled-error">{task.lastError}</span>
                  )}
                </div>
              </div>
              <div className="scheduled-task-actions">
                <button
                  type="button"
                  className="btn"
                  title={tr("立即发送")}
                  disabled={!!busy || !online}
                  onClick={() => void run(task)}
                >
                  <Play />
                  {tr("立即发送")}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={!!busy}
                  onClick={() => void toggle(task)}
                >
                  {task.enabled ? tr("停用") : tr("启用")}
                </button>
                <button
                  type="button"
                  className="btn"
                  title={tr("编辑")}
                  disabled={!!busy}
                  onClick={() => edit(task)}
                >
                  <Pencil />
                </button>
                <button
                  type="button"
                  className="btn"
                  title={tr("删除")}
                  disabled={!!busy}
                  onClick={() => void remove(task)}
                >
                  <Trash2 />
                </button>
              </div>
            </article>
          ))
        )}
      </div>
      {note}
      <footer>
        <button type="button" className="btn" onClick={dismissModal}>
          {tr("关闭")}
        </button>
      </footer>
    </Modal>
  );
}
