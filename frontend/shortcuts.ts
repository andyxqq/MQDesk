import { tr } from "./i18n";

export type ShortcutAction =
  | "send"
  | "search"
  | "quickPalette"
  | "newConnection"
  | "formatJson"
  | "focusMode"
  | "favorite"
  | "escape"
  | "navPrev"
  | "navNext";

export type ShortcutSpec = {
  action: ShortcutAction;
  label: () => string;
  scope: () => string;
  keys: (mac: boolean) => string;
};

export function detectMacPlatform() {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  const platform = nav.userAgentData?.platform ?? nav.platform ?? "";
  return /mac/i.test(platform);
}

export function isComposingKey(event: {
  isComposing?: boolean;
  keyCode?: number;
}) {
  return !!event.isComposing || event.keyCode === 229;
}

export function hasPrimaryModifier(
  event: { metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean },
  mac: boolean,
) {
  if (event.altKey) return false;
  return mac ? !!event.metaKey && !event.ctrlKey : !!event.ctrlKey && !event.metaKey;
}

export function shortcutHint(action: ShortcutAction, mac: boolean): string {
  const mod = mac ? "⌘" : "Ctrl";
  const shift = mac ? "⇧" : "Shift";
  const alt = mac ? "⌥" : "Alt";
  switch (action) {
    case "send":
      return `${mod} + Enter`;
    case "search":
      return `${mod} + F`;
    case "quickPalette":
      return `${mod} + K`;
    case "newConnection":
      return `${mod} + N`;
    case "formatJson":
      return `${mod} + ${shift} + F`;
    case "focusMode":
      return `${mod} + ${shift} + M`;
    case "favorite":
      return `${mod} + S`;
    case "escape":
      return "Esc";
    case "navPrev":
      return `${alt} + ↑`;
    case "navNext":
      return `${alt} + ↓`;
  }
}

export const shortcutCheatSheet: readonly {
  id: string;
  keys: (mac: boolean) => string;
  label: () => string;
  scope: () => string;
}[] = [
  {
    id: "send",
    keys: (mac) => shortcutHint("send", mac),
    label: () => tr("发送当前草稿"),
    scope: () => tr("焦点在发布区且满足发送条件"),
  },
  {
    id: "search",
    keys: (mac) => shortcutHint("search", mac),
    label: () => tr("聚焦消息搜索框"),
    scope: () => tr("实时搜实时列表，归档页搜归档"),
  },
  {
    id: "quickPalette",
    keys: (mac) => shortcutHint("quickPalette", mac),
    label: () => tr("打开快速查找"),
    scope: () => tr("搜连接仅切换，搜快捷指令仅填入"),
  },
  {
    id: "newConnection",
    keys: (mac) => shortcutHint("newConnection", mac),
    label: () => tr("新建连接"),
    scope: () => tr("无阻塞弹窗且配置加载完成"),
  },
  {
    id: "formatJson",
    keys: (mac) => shortcutHint("formatJson", mac),
    label: () => tr("格式化当前 JSON"),
    scope: () => tr("焦点在发布编辑器且为 JSON 格式"),
  },
  {
    id: "focusMode",
    keys: (mac) => shortcutHint("focusMode", mac),
    label: () => tr("切换专注模式"),
    scope: () => tr("有活动连接且无阻塞弹窗时"),
  },
  {
    id: "favorite",
    keys: (mac) => shortcutHint("favorite", mac),
    label: () => tr("收藏当前消息"),
    scope: () => tr("发布区收藏草稿，列表或详情收藏选中项"),
  },
  {
    id: "escape",
    keys: () => "Esc",
    label: () => tr("逐层退出当前交互"),
    scope: () => tr("优先关闭菜单/弹窗，再退出专注/搜索/详情/展开行"),
  },
  {
    id: "nav",
    keys: (mac) => `${mac ? "⌥" : "Alt"} + ↑ / ↓`,
    label: () => tr("上一条 / 下一条消息"),
    scope: () => tr("列表或详情内按当前筛选结果导航"),
  },
];

export type KeyLike = {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
};

export function matchShortcutAction(
  event: KeyLike,
  mac: boolean,
): ShortcutAction | null {
  if (isComposingKey(event)) return null;
  const key = event.key.toLowerCase();

  if (key === "escape" && !event.metaKey && !event.ctrlKey && !event.altKey) {
    return event.repeat ? null : "escape";
  }

  if (
    event.altKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey
  ) {
    if (event.key === "ArrowUp") return "navPrev";
    if (event.key === "ArrowDown") return "navNext";
    return null;
  }

  if (hasPrimaryModifier(event, mac)) {
    if (key === "enter" && !event.shiftKey) {
      return event.repeat ? null : "send";
    }
    if (key === "f" && event.shiftKey) {
      return event.repeat ? null : "formatJson";
    }
    if (key === "m" && event.shiftKey) {
      return event.repeat ? null : "focusMode";
    }
    if (key === "f" && !event.shiftKey) {
      return event.repeat ? null : "search";
    }
    if (key === "k" && !event.shiftKey) {
      return event.repeat ? null : "quickPalette";
    }
    if (key === "n" && !event.shiftKey) {
      return event.repeat ? null : "newConnection";
    }
    if (key === "s" && !event.shiftKey) {
      return event.repeat ? null : "favorite";
    }
  }

  return null;
}
