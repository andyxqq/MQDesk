/// <reference types="vite/client" />
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import SearchWorker from "./messageSearch.worker?worker&inline";
import type { Message } from "./desktop";
import { displayPayload, type View } from "./payload";
import { ranges, type Range } from "./searchRanges";

function invalid(pattern: string) {
  try {
    new RegExp(pattern);
    return false;
  } catch {
    return true;
  }
}

type Options = {
  query: string;
  exclude: string;
  matchCase: boolean;
  regex: boolean;
};
const emptySearch = { query: "", exclude: "", regex: false, matchCase: false };

type Job = { send: () => void; done: (result: unknown) => void };

// One worker per active expression. Start the deadline only when a job reaches the front.
function createSearch(options: Options, view: View) {
  const { query, exclude, matchCase, regex } = options;
  const flags = matchCase ? "g" : "gi";
  const literal =
    !regex && query
      ? new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags)
      : null;
  const normalize = (value: string) =>
    matchCase ? value : value.toLowerCase();
  const term = normalize(query);
  const omitted = normalize(exclude);
  const body = (m: Message) => displayPayload(m, m.sent ? undefined : view);
  const asyncSearch = regex && !!(term || omitted);
  const results = new WeakMap<Message, boolean>();
  const queue: Job[] = [];
  let worker: Worker | undefined;
  let timer: number;
  let stopped = false;
  let fail: () => void;
  let refresh: () => void;
  const batchSize = 1000;
  let pending = new WeakSet<Message>();
  function stop() {
    stopped = true;
    clearTimeout(timer);
    worker?.terminate();
    worker = undefined;
    queue.length = 0;
    pending = new WeakSet();
  }
  function submit<T>(data: () => object, done: (result: T) => void) {
    if (stopped) return;
    queue.push({
      send: () => worker!.postMessage({ ...options, ...data() }),
      done: (value) => done(value as T),
    });
    if (queue.length === 1 && worker) run();
  }
  function run() {
    timer = window.setTimeout(fail, 1000);
    queue[0].send();
  }
  return {
    query,
    options,
    createCounter: () => createSearch(options, view),
    asyncSearch,
    start(failed: () => void, updated: () => void) {
      refresh = updated;
      stopped = false;
      if (!asyncSearch) return;
      fail = () => {
        stop();
        failed();
      };
      try {
        worker = new SearchWorker();
      } catch {
        fail();
        return;
      }
      worker.onerror = fail;
      worker.onmessage = ({ data }) => {
        clearTimeout(timer);
        const job = queue.shift()!;
        job.done(data);
        if (queue.length) run();
      };
      if (queue.length) run();
      return stop;
    },
    matches(m: Message) {
      if (asyncSearch) return results.get(m) === true;
      const topicMatch = !term || normalize(m.topic).includes(term);
      if (topicMatch && !omitted) return true;
      const text = normalize(body(m));
      return (
        (!omitted || !text.includes(omitted)) &&
        (topicMatch || text.includes(term))
      );
    },
    scan(items: Message[], done: (count: number) => void) {
      if (stopped) return;
      items.forEach((m) => pending.add(m));
      for (let i = 0; i < items.length; i += batchSize) {
        const batch = items.slice(i, i + batchSize);
        submit(
          () => ({ rows: batch.map((m) => [m.topic, body(m)]) }),
          (hits: boolean[]) => {
            batch.forEach((m, index) => results.set(m, hits[index]));
            done(hits.filter(Boolean).length);
            if (i + batchSize >= items.length) refresh();
          },
        );
      }
    },
    unresolved: (m: Message) => !results.has(m),
    unseen: (m: Message) => !results.has(m) && !pending.has(m),
    literalHits: (text: string) => (literal ? ranges(text, literal) : []),
    highlight: (text: string, done: (hits: Range[]) => void) =>
      submit(() => ({ text }), done),
  };
}

export type MessageSearch = ReturnType<typeof createSearch>;

export function useMessageSearch(
  options: Options,
  view: View,
  connection: string,
  logs: Message[],
  previousOptions?: Options,
) {
  const { regex, query, exclude, matchCase } = options;
  const badQuery = regex && invalid(query);
  const badExclude = regex && invalid(exclude);
  const candidate = useMemo(
    () => ({ regex, query, exclude, matchCase }),
    [regex, query, exclude, matchCase],
  );
  const lastValid = useRef({ connection, options: previousOptions ?? emptySearch });
  const valid = badQuery || badExclude
    ? (lastValid.current.connection === connection ? lastValid.current.options : previousOptions ?? emptySearch)
    : candidate;
  useLayoutEffect(() => {
    lastValid.current = { connection, options: valid };
  }, [connection, valid]);
  const search = useMemo(
    () => createSearch(valid, view),
    [valid, view, connection],
  );
  const [failed, setFailed] = useState<MessageSearch>();
  const [revision, refresh] = useState(0);
  useLayoutEffect(
    () =>
      search.start(
        () => setFailed(search),
        () => refresh((n) => n + 1),
      ),
    [search],
  );
  useLayoutEffect(() => {
    if (!search.asyncSearch) return;
    search.scan(logs.filter(search.unseen), () => {});
  }, [search, logs]);
  return {
    search,
    badQuery,
    badExclude,
    searching: useMemo(
      () =>
        search.asyncSearch && failed !== search && logs.some(search.unresolved),
      [search, failed, logs, revision],
    ),
    timedOut: failed === search,
    revision,
  };
}
