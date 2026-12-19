export type Message = {
  id: string;
  sent: boolean;
  topic: string;
  qos: number;
  retain: boolean;
  stamp: string;
  text: string;
};

const desktop = (
  window as Window & {
    mygo?: {
      call(method: string, ...args: unknown[]): Promise<unknown>;
      channel<T>(receive: (value: T) => void): { close(): void };
      platform: string;
      window: {
        minimize(): Promise<void>;
        toggleMaximize(): Promise<void>;
        toggleFullScreen(): Promise<void>;
        isMaximized(): Promise<boolean>;
        close(): Promise<void>;
      };
    };
  }
).mygo;

export const isDesktop = !!desktop;
export const isMac = desktop?.platform === "darwin";
export const desktopWindow =
  isMac || desktop?.platform === "win32" ? desktop?.window : undefined;

export function loadProfiles<T>() {
  return desktop!.call("Desktop.Profiles") as Promise<T[]>;
}

export function moveProfiles(groups: Record<string, string>) {
  return desktop!.call("Desktop.MoveProfiles", groups);
}

export function saveProfile(settings: object, password: string) {
  return desktop!.call("Desktop.SaveProfile", settings, password);
}

export type Preferences = {
  theme: "light" | "dark" | "system";
  closeToTray: boolean;
};

export function loadPreferences() {
  return desktop!.call("Desktop.GetPreferences") as Promise<Preferences>;
}

export function savePreferences(preferences: Preferences) {
  return desktop!.call("Desktop.SavePreferences", preferences);
}

export function deleteProfile(id: string) {
  return desktop!.call("Desktop.DeleteProfile", id);
}

export function importProfiles(profiles: object[]) {
  return desktop!.call("Desktop.ImportProfiles", profiles);
}

export function persistSubscriptions(id: string, subscriptions: object[]) {
  return desktop!.call("Desktop.SaveSubscriptions", id, subscriptions);
}

export type Favorite = {
  id: string;
  profileId: string;
  name: string;
  topic: string;
  payload: string;
  qos: number;
  retain: boolean;
  format: "JSON" | "Text";
  createdAt: number;
};

const favoritesKey = "mqdesk.favorites";

function browserFavorites(): Favorite[] {
  try {
    const stored = JSON.parse(localStorage.getItem(favoritesKey) ?? "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

export function loadFavorites(): Promise<Favorite[]> {
  if (desktop) return desktop.call("Desktop.Favorites") as Promise<Favorite[]>;
  return Promise.resolve(browserFavorites());
}

export async function saveFavorite(favorite: Favorite) {
  if (desktop) {
    await desktop.call("Desktop.SaveFavorite", favorite);
    return;
  }
  if (
    !favorite.id.trim() ||
    !favorite.topic ||
    /[+#\0]/.test(favorite.topic) ||
    ![0, 1, 2].includes(favorite.qos) ||
    !["JSON", "Text"].includes(favorite.format)
  ) {
    throw new Error("收藏内容无效");
  }
  const favorites = browserFavorites();
  const normalized = {
    ...favorite,
    name: favorite.name.trim() || favorite.topic,
    createdAt: favorite.createdAt > 0 ? favorite.createdAt : Date.now(),
  };
  const index = favorites.findIndex((item) => item.id === favorite.id);
  if (index >= 0) favorites[index] = normalized;
  else favorites.push(normalized);
  localStorage.setItem(favoritesKey, JSON.stringify(favorites));
}

export async function deleteFavorite(id: string) {
  if (desktop) {
    await desktop.call("Desktop.DeleteFavorite", id);
    return;
  }
  localStorage.setItem(
    favoritesKey,
    JSON.stringify(browserFavorites().filter((item) => item.id !== id)),
  );
}

export type MQTTConfig = {
  host: string;
  port: number;
  clientId: string;
  username: string;
  password: string;
  cleanSession: boolean;
  keepAlive: number;
  timeout: number;
  autoReconnect: boolean;
  retrySeconds: number;
};
export type MQTTState = "connecting" | "online" | "retrying" | "offline";
type MQTTEvent = { state?: MQTTState; detail?: string; message?: Message };

export function connectMQTT(
  id: string,
  config: MQTTConfig,
  filters: Record<string, number>,
  receive: (event: MQTTEvent) => void,
) {
  if (!desktop) throw new Error("请在 MQDesk 桌面端连接 Broker");
  let active = true;
  const channel = desktop.channel<MQTTEvent>((event) => {
    if (active) receive(event);
  });
  const close = () => {
    if (!active) return;
    active = false;
    channel.close();
  };
  void desktop
    .call("Desktop.Connect", id, config, filters, channel)
    .then(
      () => {
        if (active) receive({ state: "offline" });
      },
      (error) => {
        if (active) receive({ state: "offline", detail: String(error) });
      },
    )
    .finally(close);
  return close;
}

export function setMQTTSubscriptions(
  id: string,
  filters: Record<string, number>,
) {
  return desktop!.call("Desktop.SetSubscriptions", id, filters);
}

export function publishMQTT(
  id: string,
  topic: string,
  qos: number,
  retain: boolean,
  text: string,
) {
  return desktop!.call(
    "Desktop.Publish",
    id,
    topic,
    qos,
    retain,
    text,
  ) as Promise<Message>;
}

export function signalReady() {
  if (desktop) {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        void desktop.call("Desktop.Ready").catch(console.error);
      }),
    );
  }
}

export function streamMessages(
  topic: string,
  rate: number,
  receive: (messages: Message[]) => void,
  failed: () => void,
) {
  if (!desktop) {
    const timer = window.setInterval(() => {
      const text = JSON.stringify({
        temperature: +(22 + Math.random() * 5).toFixed(1),
        humidity: 58,
        pressure: 101.3,
      });
      const now = new Date();
      receive([
        {
          id: crypto.randomUUID(),
          topic,
          text,
          sent: false,
          qos: 0,
          retain: false,
          stamp:
            now.toTimeString().slice(0, 8) +
            "." +
            String(now.getMilliseconds()).padStart(3, "0"),
        },
      ]);
    }, 1500);
    return () => window.clearInterval(timer);
  }

  let active = true;
  const channel = desktop.channel<Message[]>((messages) => {
    if (active) receive(messages);
  });
  void desktop.call("Desktop.Stream", topic, rate, channel).catch((error) => {
    if (active) {
      console.error(error);
      failed();
    }
  });
  return () => {
    active = false;
    channel.close();
  };
}
