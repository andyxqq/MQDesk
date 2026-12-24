export type SubscriptionFailure = { topic: string; detail: string };
export type Failure = {
  detail: string;
  stamp: string;
  count: number;
  attempt?: number;
  retryAt?: number;
  topics?: string;
  diagnosis: ReturnType<typeof failureInfo>;
  version: string;
  packet?: string;
};

export function redact(text: string, password: string, path = "") {
  text = text
    .replace(/(\w+:\/\/)[^/\s@]+@/g, "$1***@")
    .replace(/\b(Bearer|Basic)\s+[^\s,;]+/gi, "$1 ***")
    .replace(
      /((?:\b[\w-]*)?(?:password|passwd|token|secret|api[_-]?key|authorization|密码|令牌)["']?\s*[:=：]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1***",
    )
    .replace(/[\r\n\t]/g, " ");
  text = text.replace(/\?[^\s]*/g, "?***");
  const secrets: string[] = [];
  if (password) secrets.push(password, encodeURIComponent(password));
  if (path.includes("?")) {
    for (const value of new URLSearchParams(
      path.slice(path.indexOf("?") + 1),
    ).values())
      secrets.push(value, encodeURIComponent(value));
  }
  for (const secret of secrets
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)) {
    text = text.replaceAll(secret, "***");
  }
  return text;
}

export function failureInfo(detail: string, subscription = false) {
  const packet = detail.match(
    /^(?:连接失败|连接中断): MQTT (CONNACK|DISCONNECT) (0x[\da-f]{2})\b/i,
  );
  const code = Number(packet?.[2]);
  const field = "host";
  if (detail.startsWith("连接失败：桌面端仅支持 MQTT"))
    return {
      stage: "连接失败",
      hint: "桌面端仅支持 MQTT 3.1.1 和 5.0，无法连接此配置",
      field: "version",
    };
  if (subscription)
    return {
      stage: "订阅失败",
      hint: "检查失败 Topic 的格式和订阅权限。",
      field: "username",
    };
  if (packet?.[1] === "DISCONNECT" && code === 0x8e)
    return {
      stage: "会话被接管",
      hint: "检查其他客户端是否使用了相同的 Client ID。",
      field: "client",
    };
  if (packet?.[1] === "CONNACK") {
    if (code === 0x04 || code === 0x86)
      return {
        stage: "认证失败",
        hint: "检查用户名和密码。",
        field: "username",
      };
    if (code === 0x05 || code === 0x87)
      return {
        stage: "无权连接",
        hint: "核对账号的 Broker 连接权限。",
        field: "username",
      };
    return {
      stage: "Broker 拒绝连接",
      hint: "核对协议版本和 Broker 日志。",
      field: "version",
    };
  }
  if (detail.startsWith("连接中断:"))
    return { stage: "连接中断", hint: "检查网络和 Broker 日志。", field };
  if (
    /no such host|lookup .*: |name resolution|getaddrinfo|ENOTFOUND/i.test(
      detail,
    )
  )
    return {
      stage: "DNS 解析失败",
      hint: "检查主机拼写、DNS 和当前网络。",
      field,
    };
  if (/connection refused|actively refused|ECONNREFUSED/i.test(detail))
    return {
      stage: "端口拒绝连接",
      hint: "核对地址、端口和服务监听状态。",
      field: "port",
    };
  if (/timeout|timed out|deadline exceeded/i.test(detail))
    return {
      stage: "连接超时",
      hint: "核对地址、端口、网络和服务监听状态。",
      field,
    };
  if (/x509:|tls:|certificate|CA 证书/i.test(detail)) {
    const stage = "TLS 握手失败";
    if (/valid for|IP SANs|hostname|match.*name/i.test(detail))
      return { stage, hint: "核对主机名与证书中的域名。", field };
    if (/expired|not yet valid/i.test(detail))
      return { stage, hint: "检查证书有效期和系统时间。", field: "caPem" };
    return {
      stage,
      hint: "核对 TLS 设置、证书链和受信任的 CA。",
      field: "caPem",
    };
  }
  return {
    stage: "连接失败",
    hint: "核对地址、协议和 Broker 日志。",
    field: /WebSocket/.test(detail) ? "path" : field,
  };
}

export function nextFailure(
  previous: Failure | undefined,
  failure: Omit<Failure, "count">,
): Failure {
  return {
    ...failure,
    count:
      previous?.detail === failure.detail &&
      previous.topics === failure.topics &&
      previous.version === failure.version
        ? previous.count + 1
        : 1,
  };
}
