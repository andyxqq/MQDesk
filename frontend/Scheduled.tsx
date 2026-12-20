import { useTranslation } from "react-i18next";
import { binaryInput, type PayloadFormat } from "./payload";
import { useEffect, useState } from "react";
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

type Draft = Pick<
  ScheduledPublish,
  "topic" | "payload" | "format" | "qos" | "retain"
>;

function stamp(ms: number) {
  if (!ms) return "";
  return new Date(ms).toLocaleTimeString("zh-CN", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function intervalLabel(ms: number) {
  if (ms % 60_000 === 0) return `${ms / 60_000} 分钟`;
  if (ms % 1000 === 0) return `${ms / 1000} 秒`;
  return `${ms} 毫秒`;
}

export function ScheduledDialog({
  profileId,
  profileName,
  variables,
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
  const [format, setFormat] = useState<PayloadFormat>(draft.format);
  const [qos, setQos] = useState(draft.qos);
  const [retain, setRetain] = useState(draft.retain);
  const [interval, setIntervalSeconds] = useState("60");
  const [busy, setBusy] = useState("");
  const tasks = real ? realTasks : simTasks;

  async function reloadReal() {
    try {
      setRealTasks(await loadScheduledTasks(profileId));
    } catch (error) {
      tell(`读取定时任务失败：${String(error)}`);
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
    if (format === "JSON") {
      try {
        JSON.parse(payload);
      } catch {
        return tell(
          t("auto.8102e80534", { defaultValue: "JSON 格式有误，请检查后保存" }),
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
        t("auto.74b9efe707", {
          defaultValue: "间隔必须在 0.1 秒到 24 小时之间",
        }),
      );
    const existing = tasks.find((task) => task.id === editingId);
    const now = Date.now();
    const task: ScheduledPublish = {
      id: existing?.id || crypto.randomUUID(),
      profileId,
      name: name.trim() || trimmedTopic,
      topic: trimmedTopic,
      payload,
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
      tell(existing ? "定时任务已更新" : "定时任务已创建");
    } catch (error) {
      tell(`保存定时任务失败：${String(error)}`);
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
      tell(`更新定时任务失败：${String(error)}`);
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
      tell(t("auto.157bba769e", { defaultValue: "定时任务已删除" }));
    } catch (error) {
      tell(`删除定时任务失败：${String(error)}`);
    } finally {
      setBusy("");
    }
  }

  async function run(task: ScheduledTask) {
    if (busy) return;
    if (!online)
      return tell(t("auto.7702ef74ec", { defaultValue: "MQTT 连接已断开" }));
    setBusy(`run:${task.id}`);
    try {
      if (real) {
        await runScheduledTask(task.id);
        await reloadReal();
        tell(t("auto.caa4c5c304", { defaultValue: "已立即发送" }));
      } else {
        runSimNow(task);
        tell(t("auto.caa4c5c304", { defaultValue: "已立即发送" }));
      }
    } catch (error) {
      tell(`立即发送失败：${String(error)}`);
    } finally {
      setBusy("");
    }
  }

  return (
    <Modal
      title={t("auto.a01b57505e", { defaultValue: "定时发布" })}
      close={close}
      className="scheduled-dialog"
    >
      <form className="scheduled-form" onSubmit={save}>
        <div className="scheduled-heading">
          <strong>{profileName || "未选择连接"}</strong>
          <span>{online ? "已连接" : "未连接"}</span>
        </div>
        <div className="scheduled-fields">
          <label>
            {t("auto.2e30469899", { defaultValue: "任务名称" })}
            <input
              value={name}
              placeholder={topic || "可选"}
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
              <small>{preview.error ?? `实际主题 ${preview.topic}`}</small>
            )}
          </label>
          <label className="scheduled-payload">
            Payload
            <textarea
              value={payload}
              rows={3}
              placeholder='{"temperature": 25}'
              onChange={(event) => setPayload(event.target.value)}
            />
          </label>
          <div className="scheduled-options">
            <label>
              {t("auto.af23210621", { defaultValue: "间隔（秒）" })}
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
              {t("auto.9d2601c843", { defaultValue: "格式" })}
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
              {t("auto.c698df948d", { defaultValue: "取消编辑" })}
            </button>
          )}
          <button className="primary btn" disabled={busy === "save"}>
            <Plus />
            {editingId ? "保存修改" : "添加定时任务"}
          </button>
        </div>
      </form>
      <div className="scheduled-list">
        {real && realLoading ? (
          <p className="scheduled-empty">
            {t("auto.300ee3dee4", { defaultValue: "加载中…" })}
          </p>
        ) : !tasks.length ? (
          <p className="scheduled-empty">
            {t("auto.a5cc7bf087", { defaultValue: "暂无定时任务" })}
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
                <pre>{task.payload || "（空 Payload）"}</pre>
                <div className="scheduled-task-meta">
                  <span>{task.format}</span>
                  <span>QoS {task.qos}</span>
                  {task.retain && <span>Retain</span>}
                  <span>{task.enabled ? "已启用" : "已停用"}</span>
                  {task.enabled && online && task.nextRun > 0 && (
                    <span>
                      {t("auto.ef78984e3c", {
                        defaultValue: "下次 {stamp(task.nextRun)}",
                      })}
                    </span>
                  )}
                  {task.lastRun > 0 && (
                    <span>
                      {t("auto.1837406483", {
                        defaultValue: "上次 {stamp(task.lastRun)}",
                      })}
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
                  title={t("auto.75e3ae4250", { defaultValue: "立即发送" })}
                  disabled={!!busy || !online}
                  onClick={() => void run(task)}
                >
                  <Play />
                  {t("auto.75e3ae4250", { defaultValue: "立即发送" })}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={!!busy}
                  onClick={() => void toggle(task)}
                >
                  {task.enabled ? "停用" : "启用"}
                </button>
                <button
                  type="button"
                  className="btn"
                  title={t("auto.a7f814c0a4", { defaultValue: "编辑" })}
                  disabled={!!busy}
                  onClick={() => edit(task)}
                >
                  <Pencil />
                </button>
                <button
                  type="button"
                  className="btn"
                  title={t("auto.3755f56f2f", { defaultValue: "删除" })}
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
          {t("auto.6c14bd7f6f", { defaultValue: "关闭" })}
        </button>
      </footer>
    </Modal>
  );
}
