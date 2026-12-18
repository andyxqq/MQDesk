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
    };
  }
).mygo;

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
