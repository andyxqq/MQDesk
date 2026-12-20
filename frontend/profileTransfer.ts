import {
  resolvedSubscriptions,
  validateVariables,
  type Variables,
} from "./topicVariables";

import { parseCommands, type QuickCommand } from "./quickCommands";
import type { Favorite, Preferences, ScheduledPublish } from "./desktop";
export type ProfileSubscription = {
  topic: string;
  alias?: string;
  color: string;
  qos: number;
  enabled: boolean;
};

import { formats, binaryInput, type PayloadFormat } from "./payload";
export type Will = {
  topic: string;
  payload: string;
  format: PayloadFormat;
  qos: number;
  retain: boolean;
};

export function validateWill(will: Will) {
  const encoder = new TextEncoder();
  if (
    !will.topic.trim() ||
    /[+#\0]/.test(will.topic) ||
    encoder.encode(will.topic).length > 65535
  )
    invalid("遗嘱主题");
  if (will.format === "JSON") {
    try {
      JSON.parse(will.payload);
    } catch {
      invalid("遗嘱 JSON");
    }
  }
  if (
    (binaryInput(will.format, will.payload)?.length ??
      encoder.encode(will.payload).length) > 65535
  )
    throw new Error("遗嘱内容不能超过 65535 字节");
}
function parseWill(value: unknown): Will | null {
  if (value == null) return null;
  if (!object(value) || !formats.includes(value.format as PayloadFormat))
    invalid("遗嘱消息");
  const will = {
    topic: requiredText(value.topic, "遗嘱主题"),
    payload: optionalText(value.payload, "遗嘱内容"),
    format: value.format as PayloadFormat,
    qos: integer(value.qos, "遗嘱 QoS", 0, 2),
    retain: boolean(value.retain, "遗嘱 Retain", false),
  };
  validateWill(will);
  return will;
}
export type BackupExtras = {
  quickCommands?: boolean;
  favorites?: readonly Favorite[];
  scheduledTasks?: readonly ScheduledPublish[];
  preferences?: Preferences;
};

export type ParsedBackup = {
  profiles: SavedProfile[];
  groups: string[];
  favorites?: Favorite[];
  scheduledTasks?: ScheduledPublish[];
  preferences?: Preferences;
  profileIdMap?: Record<string, string>;
};

export type SavedProfile = {
  path: string;
  caPem: string;
  will: Will | null;
  id: string;
  group: string;
  name: string;
  host: string;
  port: string;
  protocol: string;
  version: string;
  client: string;
  username: string;
  password: string;
  timeout: string;
  keepAlive: string;
  sessionExpiry: number;
  clean: boolean;
  autoReconnect: boolean;
  interval: string;
  variables: Variables;
  quickCommands: QuickCommand[];
  subscriptions: ProfileSubscription[];
};

type Fields = Record<string, unknown>;

function object(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(field: string): never {
  throw new Error(`${field}格式无效`);
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) {
    invalid(field);
  }
  return value;
}

function optionalText(value: unknown, field: string): string {
  if (value == null) return "";
  if (typeof value !== "string") invalid(field);
  return value;
}

function boolean(value: unknown, field: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") invalid(field);
  return value;
}

function integer(
  value: unknown,
  field: string,
  min: number,
  max: number,
): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    invalid(field);
  }
  return value;
}

function payloadFormat(value: unknown, field: string): PayloadFormat {
  if (typeof value !== "string" || !formats.includes(value as PayloadFormat))
    invalid(field);
  return value as PayloadFormat;
}

function validTopic(value: string, field: string) {
  if (!value || /[+#\0]/.test(value)) invalid(field);
  return value;
}

function parseFavorites(value: unknown): Favorite[] {
  if (!Array.isArray(value)) invalid("收藏列表");
  return value.map((item, index) => {
    const label = `收藏 ${index + 1}`;
    if (!object(item)) invalid(label);
    const topic = validTopic(
      requiredText(item.topic, `${label}的主题`).trim(),
      `${label}的主题`,
    );
    const format = payloadFormat(item.format, `${label}的格式`);
    return {
      id: optionalText(item.id, `${label}的 ID`).trim() || crypto.randomUUID(),
      profileId: optionalText(item.profileId, `${label}的连接`).trim(),
      name: optionalText(item.name, `${label}的名称`).trim() || topic,
      topic,
      payload: optionalText(item.payload, `${label}的消息`),
      qos: integer(item.qos ?? 0, `${label}的 QoS`, 0, 2),
      retain: boolean(item.retain, `${label}的 Retain`, false),
      format,
      createdAt: integer(
        item.createdAt ?? 0,
        `${label}的创建时间`,
        0,
        Number.MAX_SAFE_INTEGER,
      ),
    };
  });
}

function parseScheduledTasks(value: unknown): ScheduledPublish[] {
  if (!Array.isArray(value)) invalid("定时任务列表");
  return value.map((item, index) => {
    const label = `定时任务 ${index + 1}`;
    if (!object(item)) invalid(label);
    const topic = validTopic(
      requiredText(item.topic, `${label}的主题`).trim(),
      `${label}的主题`,
    );
    const format = payloadFormat(item.format, `${label}的格式`);
    const payload = optionalText(item.payload, `${label}的消息`);
    if (format === "JSON") {
      try {
        JSON.parse(payload);
      } catch {
        invalid(`${label}的消息`);
      }
    } else if (format === "Hex" || format === "Base64") {
      try {
        binaryInput(format, payload);
      } catch {
        invalid(`${label}的消息`);
      }
    }
    return {
      id: optionalText(item.id, `${label}的 ID`).trim() || crypto.randomUUID(),
      profileId: requiredText(item.profileId, `${label}的连接`).trim(),
      name: optionalText(item.name, `${label}的名称`).trim() || topic,
      topic,
      payload,
      format,
      qos: integer(item.qos ?? 0, `${label}的 QoS`, 0, 2),
      retain: boolean(item.retain, `${label}的 Retain`, false),
      intervalMs: integer(item.intervalMs, `${label}的间隔`, 100, 86_400_000),
      enabled: boolean(item.enabled, `${label}的启用状态`, true),
      createdAt: integer(
        item.createdAt ?? 0,
        `${label}的创建时间`,
        0,
        Number.MAX_SAFE_INTEGER,
      ),
      updatedAt: integer(
        item.updatedAt ?? 0,
        `${label}的更新时间`,
        0,
        Number.MAX_SAFE_INTEGER,
      ),
    };
  });
}

function parsePreferences(value: unknown): Preferences {
  if (!object(value)) invalid("偏好设置");
  if (
    value.theme !== "light" &&
    value.theme !== "dark" &&
    value.theme !== "system"
  )
    invalid("偏好设置主题");
  return {
    theme: value.theme,
    closeToTray: boolean(value.closeToTray, "偏好设置关闭到托盘", false),
    historyLimit: integer(
      value.historyLimit ?? 500,
      "发送历史上限",
      1,
      100_000,
    ),
    language: value.language === "en-US" ? "en-US" : "zh-CN",

  };
}

function parseSubscriptions(value: unknown): ProfileSubscription[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) invalid("订阅列表");
  return value.map((subscription: unknown, index) => {
    if (!object(subscription)) invalid(`订阅 ${index + 1}`);
    const topic = requiredText(subscription.topic, `订阅 ${index + 1} 的主题`);
    const parts = topic.split("/");
    if (
      parts.some(
        (part, i) =>
          (part.includes("+") && part !== "+") ||
          (part.includes("#") && (part !== "#" || i !== parts.length - 1)),
      )
    )
      invalid(`订阅 ${index + 1} 的主题`);
    const { color } = subscription;
    return {
      topic,
      qos: integer(subscription.qos ?? 0, "订阅 QoS", 0, 2),
      alias:
        optionalText(subscription.mqdeskAlias, "订阅别名").trim() || undefined,
      enabled: !boolean(subscription.disabled, "订阅停用状态", false),
      color:
        typeof color === "string" && /^#[\da-f]{6}$/i.test(color)
          ? color
          : "#347cf5",
    };
  });
}

export function parseProfiles(text: string): SavedProfile[] {
  return parseProfileBackup(text).profiles;
}

export function parseProfileBackup(text: string): ParsedBackup {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("无法读取 JSON，请选择 MQTTX 格式的连接备份文件");
  }
  const root = object(data) && data.format === "mqdesk-backup" ? data : null;
  if (root && root.version !== 2) throw new Error("不支持此备份版本");
  if (root && !Array.isArray(root.records)) invalid("备份记录");
  const records: unknown[] = root
    ? (root.records as unknown[])
    : Array.isArray(data)
      ? data
      : [data];
  const collections = new Map<unknown, Fields>();
  const groups = new Set<string>();
  function addGroup(path: string) {
    let prefix = "";
    for (const part of path.split("/")) {
      requiredText(part, "分组");
      prefix = prefix ? `${prefix}/${part}` : part;
      groups.add(prefix);
    }
  }
  for (const value of records) {
    if (!object(value) || value.isCollection !== true || value.id == null)
      continue;
    if (collections.has(value.id)) invalid("重复的分组 ID");
    collections.set(value.id, value);
  }
  function parentPath(id: unknown) {
    const seen = new Set<unknown>();
    const parts: string[] = [];
    while (id != null && id !== "") {
      const parent = collections.get(id);
      if (!parent || seen.has(id)) invalid("父分组");
      seen.add(id);
      parts.push(requiredText(parent.name, "分组").trim());
      id = parent.parentId;
    }
    return parts.reverse().join("/");
  }
  const profiles: SavedProfile[] = [];
  const profileIdMap: Record<string, string> = {};
  for (const [index, value] of records.entries()) {
    try {
      if (!object(value)) invalid("连接记录");
      const name = requiredText(value.name, "连接名称");
      if (boolean(value.isCollection, "记录类型", false)) {
        addGroup(
          [parentPath(value.parentId), name.trim()].filter(Boolean).join("/"),
        );
        continue;
      }
      const group =
        optionalText(value.mqdeskGroup, "分组").trim() ||
        parentPath(value.parentId);
      if (group) addGroup(group);
      const host = requiredText(value.host, "主机");
      if (/[\s/?#@]/.test(host)) invalid("主机");
      const port = integer(value.port, "端口", 1, 65535);
      const protocol = value.protocol ?? "mqtt";
      if (
        protocol !== "mqtt" &&
        protocol !== "mqtts" &&
        protocol !== "ws" &&
        protocol !== "wss"
      )
        invalid("连接协议");
      const ssl = boolean(value.ssl, "TLS 状态", false);
      const version = value.mqttVersion ?? "3.1.1";
      if (version !== "3.1" && version !== "3.1.1" && version !== "5.0")
        invalid("MQTT 版本");
      let sessionExpiry = 0;
      if (version === "5.0") {
        const properties = value.properties ?? {};
        if (!object(properties)) invalid("MQTT 5 属性");
        const { sessionExpiryInterval = value.sessionExpiry } = properties;
        if (sessionExpiryInterval !== undefined)
          sessionExpiry = integer(
            sessionExpiryInterval,
            "会话过期时间",
            0,
            0xffffffff,
          );
      }
      const timeoutMs = integer(
        value.connectTimeout ?? 10_000,
        "连接超时",
        0,
        Number.MAX_SAFE_INTEGER,
      );
      const retryMs = integer(
        value.reconnectPeriod ?? 4_000,
        "重连周期",
        0,
        Number.MAX_SAFE_INTEGER,
      );
      const autoReconnect = boolean(value.reconnect, "自动重连状态", false);
      const raw = value.mqdeskVariables ?? {};
      if (!object(raw)) invalid("连接变量");
      const variables = validateVariables(Object.entries(raw));
      const subscriptions = parseSubscriptions(value.subscriptions);
      resolvedSubscriptions(subscriptions, variables);
      const importedId = crypto.randomUUID();
      if (root && value.id != null) profileIdMap[String(value.id)] = importedId;
      profiles.push({
        // Import copies so backup IDs cannot overwrite existing profiles.
        id: importedId,
        group,
        name,
        host,
        port: String(port),
        protocol:
          ssl && protocol === "mqtt"
            ? "mqtts"
            : ssl && protocol === "ws"
              ? "wss"
              : protocol,
        path: optionalText(value.path, "WebSocket 路径") || "/mqtt",
        caPem: optionalText(value.mqdeskCaPem, "CA 证书"),
        will: parseWill(value.mqdeskWill),
        version,
        client: requiredText(value.clientId, "客户端 ID"),
        username: optionalText(value.username, "用户名"),
        password: optionalText(value.password, "密码"),
        timeout: String(
          Math.min(120, Math.max(1, Math.ceil(timeoutMs / 1000))),
        ),
        keepAlive: String(
          integer(value.keepalive ?? 60, "Keep Alive", 0, 65535),
        ),
        sessionExpiry,
        clean: boolean(value.clean, "会话清理状态", true),
        autoReconnect: autoReconnect && retryMs > 0,
        interval: String(
          Math.min(2_147_483, Math.max(1, Math.ceil(retryMs / 1000))),
        ),
        quickCommands: parseCommands(value.mqdeskQuickCommands),
        variables,
        subscriptions,
      });
    } catch (error) {
      throw new Error(
        `第 ${index + 1} 条记录：${error instanceof Error ? error.message : "格式无效"}`,
      );
    }
  }
  if (!profiles.length && !groups.size)
    throw new Error("备份文件中没有连接配置或分组");
  const result: ParsedBackup = { profiles, groups: [...groups] };
  if (root) {
    result.profileIdMap = profileIdMap;
    if ("favorites" in root) result.favorites = parseFavorites(root.favorites);
    if ("scheduledTasks" in root)
      result.scheduledTasks = parseScheduledTasks(root.scheduledTasks);
    if ("preferences" in root)
      result.preferences = parsePreferences(root.preferences);
  }
  return result;
}

// Version 1 fixes PBKDF2-SHA256 parameters and AES-256-GCM with a 128-bit tag.
async function backupKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600_000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function base64(bytes: Uint8Array) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 32768)
    raw += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(raw);
}

export async function encryptProfiles(
  profiles: readonly SavedProfile[],
  groups: readonly string[],
  password: string,
  extras: BackupExtras = {},
) {
  if (password.trim().length < 8) throw new Error("备份密码至少需要 8 个字符");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await backupKey(password, salt);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(serializeBackup(profiles, groups, true, extras)),
  );
  return JSON.stringify({
    mqdeskEncrypted: 1,
    salt: base64(salt),
    iv: base64(iv),
    data: base64(new Uint8Array(encrypted)),
  });
}

export function encryptedBackup(text: string) {
  let value;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
  if (!object(value) || !("mqdeskEncrypted" in value)) return null;
  if (value.mqdeskEncrypted !== 1) throw new Error("不支持此加密备份版本");
  function decode(field: unknown) {
    if (typeof field !== "string") throw new Error("加密备份格式错误");
    return Uint8Array.from(atob(field), (c) => c.charCodeAt(0));
  }
  const salt = decode(value.salt),
    iv = decode(value.iv),
    data = decode(value.data);
  if (salt.length !== 16 || iv.length !== 12 || data.length < 16)
    throw new Error("加密备份格式错误");
  return async (password: string) => {
    const key = await backupKey(password, salt);
    let plain;
    try {
      plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
    } catch {
      throw new Error("备份密码错误或文件已损坏");
    }
    return parseProfileBackup(new TextDecoder().decode(plain));
  };
}

export function serializeProfiles(
  profiles: readonly SavedProfile[],
  groups: readonly string[] = [],
  extras: BackupExtras = {},
): string {
  return serializeBackup(profiles, groups, false, extras);
}

function serializeBackup(
  profiles: readonly SavedProfile[],
  groups: readonly string[],
  includePasswords: boolean,
  extras: BackupExtras = {},
) {
  const collections = new Map<
    string,
    {
      id: string;
      name: string;
      parentId: string | null;
      isCollection: true;
      orderId: number;
    }
  >();
  for (const path of [...groups, ...profiles.map((p) => p.group)]) {
    if (!path) continue;
    let prefix = "";
    for (const name of path.split("/")) {
      const parentId = collections.get(prefix)?.id ?? null;
      prefix = prefix ? `${prefix}/${name}` : name;
      if (!collections.has(prefix))
        collections.set(prefix, {
          id: crypto.randomUUID(),
          name,
          parentId,
          isCollection: true,
          orderId: collections.size,
        });
    }
  }
  const connections = profiles.map((profile, orderId) => {
    const ssl = profile.protocol === "mqtts" || profile.protocol === "wss";
    return {
      id: profile.id,
      mqdeskGroup: profile.group || undefined,
      mqdeskQuickCommands:
        extras.quickCommands !== false && profile.quickCommands.length
          ? profile.quickCommands
          : undefined,
      mqdeskVariables: Object.keys(profile.variables).length
        ? profile.variables
        : undefined,
      name: profile.name,
      host: profile.host,
      port: Number(profile.port),
      protocol: profile.protocol,
      mqttVersion: profile.version,
      clientId: profile.client,
      username: profile.username,
      password: includePasswords ? profile.password : undefined,
      keepalive: Number(profile.keepAlive),
      connectTimeout: Number(profile.timeout) * 1000,
      properties:
        profile.version === "5.0"
          ? { sessionExpiryInterval: profile.sessionExpiry }
          : undefined,
      clean: profile.clean,
      reconnect: profile.autoReconnect,
      reconnectPeriod: Number(profile.interval) * 1000,
      ssl,
      certType: ssl ? "server" : "",
      mqdeskCaPem: ssl ? profile.caPem || undefined : undefined,
      mqdeskWill: profile.will ?? undefined,
      ca: "",
      cert: "",
      key: "",
      path:
        profile.protocol === "ws" || profile.protocol === "wss"
          ? profile.path || "/mqtt"
          : "",
      isCollection: false,
      parentId: collections.get(profile.group)?.id ?? null,
      orderId: collections.size + orderId,
      unreadMessageCount: 0,
      subscriptions: profile.subscriptions.map(
        ({ topic, qos, enabled, color, alias }) => ({
          topic,
          mqdeskAlias: alias || undefined,
          qos,
          disabled: !enabled,
          color,
        }),
      ),
      messages: [],
    };
  });
  const records = [...collections.values(), ...connections];
  const hasExtras =
    extras.favorites !== undefined ||
    extras.scheduledTasks !== undefined ||
    extras.preferences !== undefined;
  if (!hasExtras) return JSON.stringify(records, null, 2) + "\n";
  const backup: Fields = {
    format: "mqdesk-backup",
    version: 2,
    records,
  };
  if (extras.favorites !== undefined)
    backup.favorites = extras.favorites.map(
      ({
        id,
        profileId,
        name,
        topic,
        payload,
        qos,
        retain,
        format,
        createdAt,
      }) => ({
        id,
        profileId,
        name,
        topic,
        payload,
        qos,
        retain,
        format,
        createdAt,
      }),
    );
  if (extras.scheduledTasks !== undefined)
    backup.scheduledTasks = extras.scheduledTasks.map(
      ({
        id,
        profileId,
        name,
        topic,
        payload,
        format,
        qos,
        retain,
        intervalMs,
        enabled,
        createdAt,
        updatedAt,
      }) => ({
        id,
        profileId,
        name,
        topic,
        payload,
        format,
        qos,
        retain,
        intervalMs,
        enabled,
        createdAt,
        updatedAt,
      }),
    );
  if (extras.preferences !== undefined)
    backup.preferences = {
      theme: extras.preferences.theme,
      closeToTray: extras.preferences.closeToTray,
      historyLimit: extras.preferences.historyLimit,
    };
  return JSON.stringify(backup, null, 2) + "\n";
}
