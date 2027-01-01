import { tr } from "./i18n";

export const defaultPorts = {
  mqtt: "1883",
  mqtts: "8883",
  ws: "8083",
  wss: "8084",
};

type Address = { protocol: string; host: string; port: string; path: string };

export function validBrokerHost(host: string) {
  if (!host || /[\s/?#@\\]/.test(host)) return false;
  if (host.includes(":")) {
    const address = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
    if (!/^[a-f\d:.]+$/i.test(address)) return false;
    try {
      new URL(`mqtt://[${address}]`);
      return true;
    } catch {
      return false;
    }
  }
  const name = host.replace(/\.$/, "");
  return name.length <= 253 && name.split(".").every(
    label => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label),
  );
}

export function brokerAddress(
  { protocol, host, port, path }: Address,
  includePath = true,
) {
  if (!validBrokerHost(host)) return "";
  const name = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `${protocol}://${name}:${port}${includePath && (protocol === "ws" || protocol === "wss") ? path : ""}`;
}

export function parseBrokerPaste(text: string, current: Address) {
  const match = /^([a-z][a-z\d+.-]*):\/\/([^/?#]*)([\s\S]*)$/i.exec(
    text.trim(),
  );
  if (!match) return null;
  const [, scheme, authority, suffix] = match;
  const protocol = scheme.toLowerCase();
  if (authority.includes("@"))
    return { error: tr("请在认证字段中填写用户名和密码") };
  if (!Object.hasOwn(defaultPorts, protocol))
    return { error: tr("仅支持 MQTT、MQTTS、WS 和 WSS 协议") };
  if (suffix.includes("#")) return { error: tr("连接地址不能包含片段（#）") };

  // Read the raw port and suffix before URL normalization can drop :80 or :443.
  const parts = /^(\[[^\]]+\]|[^:]*)(?::(.*))?$/.exec(authority);
  if (!parts?.[1]) return { error: tr("请输入有效的主机地址") };
  const [, name, explicit] = parts;
  if (!validBrokerHost(name)) return { error: tr("请输入有效的主机地址") };
  const host = name.startsWith("[") ? new URL(`mqtt://${name}`).hostname.slice(1, -1) : name;
  if (
    explicit !== undefined &&
    (!/^\d+$/.test(explicit) || +explicit < 1 || +explicit > 65535)
  ) {
    return { error: tr("端口必须是 1 到 65535 的整数") };
  }
  const port =
    explicit === undefined
      ? defaultPorts[protocol as keyof typeof defaultPorts]
      : String(+explicit);
  const ws = protocol === "ws" || protocol === "wss";
  if (!ws && suffix && suffix !== "/")
    return { error: tr("MQTT 和 MQTTS 地址不能包含业务路径或查询参数") };
  const path =
    ws && suffix.startsWith("/") ? suffix : `/mqtt${ws ? suffix : ""}`;
  if (
    /[\s\\]|%(?![\da-f]{2})/i.test(path) ||
    /^\/(?:\/|%2f)|%5c/i.test(path.split("?")[0])
  ) {
    return { error: tr("WebSocket 路径或查询参数无效") };
  }
  const previous: Address = {
    protocol: current.protocol,
    host: current.host,
    port: current.port,
    path: current.path,
  };
  return { address: { protocol, host, port, path }, previous };
}
