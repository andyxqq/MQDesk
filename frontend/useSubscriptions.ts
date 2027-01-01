import { startTransition, useState, useEffect, useMemo } from "react";

import { subscriptionChanges } from "./connectionEvents";

import { redact, type SubscriptionFailure } from "./connectionFailure";

import { type SubscriptionMenuTarget } from "./SubscriptionMenu";
import { type ProfileSubscription as Sub } from "./profileTransfer";

import { persistVariables, persistSubscriptions, setMQTTSubscriptions } from "./desktop";

import { resolveSubscriptionsSafe, resolveTopic, type Variables } from "./topicVariables";

import { tr } from "./i18n";
import { Connection } from "./workspace";

import type { useMessageStream } from "./useMessageStream";
import type { useConnections } from "./useConnections";
import type { useDrafts } from "./useDrafts";

export function useResolvedSubscriptions({ subscriptions, variables }: Connection) {
  return useMemo(() => {
    let resolved;
    try {
      resolved = resolveSubscriptionsSafe(subscriptions, variables);
    } catch {
      // Older profiles may contain conflicting or invalid templates.
      const active: Sub[] = [];
      const byTemplate = new Map<string, string>();
      const skipped: { subscription: Sub; error: string }[] = [];
      for (const sub of subscriptions) {
        try {
          const topic = resolveTopic(sub.topic, variables, true);
          active.push({ ...sub, topic });
          byTemplate.set(sub.topic, topic);
        } catch (error) {
          skipped.push({ subscription: sub, error: (error as Error).message });
        }
      }
      resolved = { active, byTemplate, skipped };
    }
    return {
      actualSubs: resolved.active,
      actualSubMap: resolved.byTemplate,
      skippedSubMap: new Map(
        resolved.skipped.map(({ subscription, error }) => [subscription.topic, error]),
      ),
    };
  }, [subscriptions, variables]);
}

type Props = {
  subscriptionWrites: React.RefObject<Set<string>>;
  c: Connection;
  actualSubs: Sub[];
  tell: (message: string) => void;
  close: () => void;
  actualSubMap: Map<string, string>;
  filter: ReturnType<typeof useMessageStream>["filter"];
  filterBy: ReturnType<typeof useMessageStream>["filterBy"];
  filters: ReturnType<typeof useConnections>["filters"];
  sessions: ReturnType<typeof useConnections>["sessions"];
  reportSubscriptions: ReturnType<typeof useConnections>["reportSubscriptions"];
  stop: ReturnType<typeof useConnections>["stop"];
  record: ReturnType<typeof useConnections>["record"];
  patch: ReturnType<typeof useDrafts>["patch"];
};

export function useSubscriptions({
  subscriptionWrites,
  c,
  actualSubs,
  tell,
  close,
  actualSubMap,
  filter,
  filterBy,
  filters,
  sessions,
  reportSubscriptions,
  stop,
  record,
  patch,
}: Props) {
  const [editing, edit] = useState(-1);
  const [subscriptionMenu, setSubscriptionMenu] = useState<SubscriptionMenuTarget | null>(null);
  async function retrySubscriptions(session: { id: string }) {
    subscriptionWrites.current.add(c.id);
    try {
      const failures = await setMQTTSubscriptions(session.id, filters(actualSubs));
      if (sessions.current.get(c.id) === session) reportSubscriptions(c, failures ?? []);
    } catch (error) {
      if (sessions.current.get(c.id) === session) tell(redact(String(error), c.password, c.path));
    } finally {
      subscriptionWrites.current.delete(c.id);
    }
  }
  async function reorderSubscriptions(subscriptions: Sub[]) {
    if (subscriptionWrites.current.has(c.id)) return tell(tr("正在更新订阅，请稍候"));
    subscriptionWrites.current.add(c.id);
    try {
      if (c.real) await persistSubscriptions(c.id, subscriptions);
      else
        localStorage.setItem(
          `mqdesk.subscriptionOrder.${c.id}`,
          JSON.stringify(subscriptions.map((row) => row.topic)),
        );
      patch({ subscriptions });
    } catch (error) {
      tell(tr("保存订阅排序失败：{{error}}", { error: String(error) }));
    } finally {
      subscriptionWrites.current.delete(c.id);
    }
  }
  async function saveSubscriptions(subscriptions: Sub[], variables?: Variables) {
    let next: Sub[];
    let skippedEnabled: { subscription: Sub; error: string }[] = [];
    try {
      const resolved = resolveSubscriptionsSafe(subscriptions, variables ?? c.variables);
      next = resolved.active;
      skippedEnabled = resolved.skipped.filter((item) => item.subscription.enabled);
    } catch (error) {
      return tell((error as Error).message);
    }
    const session = sessions.current.get(c.id);
    if (subscriptionWrites.current.has(c.id)) return tell(tr("正在更新订阅，请稍候"));
    const action = variables ? tr("保存变量") : tr("保存订阅");
    subscriptionWrites.current.add(c.id);
    let applied = false;
    let failures: SubscriptionFailure[] = [];
    try {
      if (session) {
        failures = (await setMQTTSubscriptions(session.id, filters(next))) ?? [];
        applied = true;
      }
      if (c.real) {
        if (variables) await persistVariables(c.id, variables);
        else await persistSubscriptions(c.id, subscriptions);
      } else if (variables) {
        localStorage.setItem(`mqdesk.variables.${c.id}`, JSON.stringify(variables));
      }
    } catch (error) {
      if (applied && session && sessions.current.get(c.id) === session) {
        try {
          await setMQTTSubscriptions(session.id, filters(actualSubs));
        } catch {
          stop(c, tr("恢复订阅失败，已断开连接"));
        }
      }
      const reason = tr("{{action}}失败：{{error}}", {
        action,
        error: redact(String(error), c.password, c.path),
      });
      record(c, "错误", reason);
      return tell(reason);
    } finally {
      subscriptionWrites.current.delete(c.id);
    }
    if (session && sessions.current.get(c.id) === session && (c.online || failures.length))
      reportSubscriptions(c, failures);
    record(c, "信息", ...subscriptionChanges(actualSubs, next, c.online, failures).slice(-1000));
    if (skippedEnabled.length) {
      record(
        c,
        "警告",
        ...skippedEnabled.map((item) =>
          tr("暂不订阅 {{topic}}（{{error}}）", {
            topic: item.subscription.topic,
            error: item.error,
          }),
        ),
      );
      tell(
        skippedEnabled.length === 1
          ? tr("已保存；{{topic}} 缺少变量，暂不订阅（{{error}}）", {
              topic: skippedEnabled[0].subscription.topic,
              error: skippedEnabled[0].error,
            })
          : tr("已保存；{{count}} 个订阅缺少变量，暂不订阅", {
              count: skippedEnabled.length,
            }),
      );
    }
    if (variables) patch({ variables });
    else if (subscriptions.length < c.subscriptions.length)
      startTransition(() => patch({ subscriptions }));
    else patch({ subscriptions });
    if (!subscriptions.some((item) => item.enabled && item.topic === filter)) filterBy("");
    close();
  }
  const [subQuery, setSubQuery] = useState<string | null>(null);
  const [compactSubs, setCompactSubs] = useState(
    () => localStorage.getItem("mqdesk.compactSubs") !== "0",
  );
  useEffect(() => setSubQuery(null), [c.id]);
  const shownSubs = useMemo(() => {
    const term = subQuery?.trim().toLowerCase();
    return term
      ? c.subscriptions.filter((s) =>
          [s.alias, s.topic, actualSubMap.get(s.topic)].some((value) =>
            value?.toLowerCase().includes(term),
          ),
        )
      : c.subscriptions;
  }, [subQuery, c.subscriptions, actualSubMap]);
  const sub = c.subscriptions[editing];
  const menuIndex = c.subscriptions.findIndex((item) => item.topic === subscriptionMenu?.topic);
  const menuSub = c.subscriptions[menuIndex];
  return {
    setSubscriptionMenu,
    saveSubscriptions,
    sub,
    compactSubs,
    subQuery,
    setSubQuery,
    setCompactSubs,
    edit,
    shownSubs,
    reorderSubscriptions,
    subscriptionMenu,
    menuSub,
    menuIndex,
    retrySubscriptions,
  };
}
