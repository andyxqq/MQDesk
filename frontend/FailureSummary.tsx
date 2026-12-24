import { tr } from "./i18n";
import type { Failure } from "./connectionFailure";
import "./connectionFailure.css";

export function FailureSummary({
  failure,
  name,
  connecting,
  edit,
  logs,
  retry,
  stop,
}: {
  failure: Failure;
  name: string;
  connecting: boolean;
  edit: () => void;
  logs: () => void;
  retry: () => void;
  stop: () => void;
}) {
  const { stage, hint } = failure.diagnosis;
  return (
    <div id="connection-failure" className="failure-summary">
      <strong>
        {name} · {tr(stage)} · MQTT {failure.version} {failure.packet}
      </strong>
      <div>
        {tr("最近失败 {{stamp}} · 连续 {{count}} 次", {
          stamp: failure.stamp,
          count: failure.count,
        })}
      </div>
      {failure.topics && <div>Topic · {failure.topics}</div>}
      <p>{tr(hint)}</p>
      {failure.retryAt && (
        <p>
          {tr("下次尝试 {{time}}", {
            time: new Date(failure.retryAt).toLocaleString(),
          })}
        </p>
      )}
      <details>
        <summary>{tr("脱敏技术详情")}</summary>
        <code>{failure.detail}</code>
      </details>
      <div className="failure-actions">
        <button onClick={edit}>{tr("编辑连接")}</button>
        <button onClick={logs}>{tr("查看日志")}</button>
        <button disabled={connecting} onClick={retry}>
          {failure.topics ? tr("重试订阅") : failure.retryAt ? tr("立即重试") : tr("重新连接")}
        </button>
        {failure.retryAt && <button onClick={stop}>{tr("停止重试")}</button>}
      </div>
    </div>
  );
}
