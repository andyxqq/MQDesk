import type { ProfileSubscription } from "./profileTransfer";
import { tr } from "./i18n";

export type Variables = Record<string, string>;
const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const encoder = new TextEncoder();

export class MissingVariableError extends Error {
  name: string;
  constructor(variable: string) {
    super(tr("缺少变量：{{name}}", { name: variable }));
    this.name = variable;
  }
}

export function validateVariables(rows: [string, unknown][]): Variables {
  const result: Variables = Object.create(null);
  for (const [name, value] of rows) {
    if (!identifier.test(name))
      throw new Error(tr("变量名无效：{{name}}", { name: name || tr("未填写") }));
    if (Object.hasOwn(result, name)) throw new Error(tr("变量名重复：{{name}}", { name }));
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.includes("\0") ||
      value.includes("${")
    )
      throw new Error(tr("请为 {{name}} 填写非空值，不支持嵌套变量", { name }));
    result[name] = value;
  }
  return result;
}

export function resolveTopic(
  template: string,
  variables: Variables,
  subscription = false,
) {
  const topic = template.replace(/\$\{([^}]*)\}/g, (_, name: string) => {
    if (!identifier.test(name))
      throw new Error(tr("变量名无效：{{name}}", { name }));
    if (!Object.hasOwn(variables, name))
      throw new MissingVariableError(name);
    return variables[name];
  });
  if (topic.includes("${")) throw new Error(tr("变量格式错误，请使用 ${sn}"));
  return validateTopic(topic, subscription);
}

export function validateTopic(topic: string, subscription = false) {
  if (
    !topic.trim() ||
    topic.includes("\0") ||
    encoder.encode(topic).length > 65535
  )
    throw new Error(tr("主题不能为空、包含空字符或超过 65535 字节"));
  if (!subscription && /[+#]/.test(topic))
    throw new Error(tr("发布主题不能包含通配符"));
  if (
    subscription &&
    topic
      .split("/")
      .some(
        (part, i, parts) =>
          (part.includes("+") && part !== "+") ||
          (part.includes("#") && (part !== "#" || i !== parts.length - 1)),
      )
  )
    throw new Error(tr("订阅通配符位置无效：{{topic}}", { topic }));
  return topic;
}

export function resolvedSubscriptions(
  subs: ProfileSubscription[],
  variables: Variables,
) {
  const seen = new Set<string>();
  return subs.map((sub) => {
    const topic = resolveTopic(sub.topic, variables, true);
    if (seen.has(topic)) throw new Error(tr("订阅主题冲突：{{topic}}", { topic }));
    seen.add(topic);
    return { ...sub, topic };
  });
}

export type SkippedSubscription = {
  subscription: ProfileSubscription;
  error: string;
};

export function resolveSubscriptionsSafe(
  subs: ProfileSubscription[],
  variables: Variables,
) {
  const seen = new Set<string>();
  const active: ProfileSubscription[] = [];
  const skipped: SkippedSubscription[] = [];
  const byTemplate = new Map<string, string>();
  for (const sub of subs) {
    let topic: string;
    try {
      topic = resolveTopic(sub.topic, variables, true);
    } catch (error) {
      if (error instanceof MissingVariableError) {
        skipped.push({ subscription: sub, error: error.message });
        continue;
      }
      throw error;
    }
    if (seen.has(topic)) throw new Error(tr("订阅主题冲突：{{topic}}", { topic }));
    seen.add(topic);
    active.push({ ...sub, topic });
    byTemplate.set(sub.topic, topic);
  }
  return { active, skipped, byTemplate };
}

export function previewTopic(template: string, variables: Variables, literalTopic = false) {
  try {
    return { topic: literalTopic ? validateTopic(template) : resolveTopic(template, variables) };
  } catch (error) {
    return { error: (error as Error).message };
  }
}
