import { binaryInput, formats } from "./payload";
import {
  supportsPayloadTemplate,
  validateTemplateSyntax,
} from "./payloadTemplate";
import type { Favorite } from "./desktop";
import { resolveTopic, validateTopic } from "./topicVariables";
import { tr } from "./i18n";

export const quickColors = [
  "default",
  "blue",
  "green",
  "orange",
  "red",
  "purple",
  "gray",
] as const;
export type QuickCommand = Omit<Favorite, "profileId" | "createdAt"> & {
  literalTopic?: boolean;
  color: (typeof quickColors)[number];
};

export function newCommand(source?: Partial<QuickCommand>): QuickCommand {
  return {
    id: crypto.randomUUID(),
    name: source?.name ?? "",
    color: source?.color ?? "default",
    topic: source?.topic ?? "",
    literalTopic: source?.literalTopic === true,
    payload: source?.payload ?? "",
    payloadTemplate: source?.payloadTemplate === true,
    format: source?.format ?? "JSON",
    qos: source?.qos ?? 0,
    retain: source?.retain ?? false,
  };
}

export function validateCommand(item: QuickCommand) {
  if (typeof item.name !== "string" || !item.name.trim())
    throw new Error(tr("请输入按钮名称"));
  if (typeof item.topic !== "string") throw new Error(tr("请输入主题"));
  if (item.literalTopic === true) validateTopic(item.topic);
  else {
    // Validate template syntax even before device variables are configured.
    resolveTopic(item.topic.replace(/\$\{[A-Za-z_][A-Za-z0-9_]*\}/g, "x"), {});
  }
  if (
    (item.literalTopic !== undefined && typeof item.literalTopic !== "boolean") ||
    !quickColors.includes(item.color) ||
    ![0, 1, 2].includes(item.qos) ||
    typeof item.retain !== "boolean" ||
    (item.payloadTemplate !== undefined &&
      typeof item.payloadTemplate !== "boolean") ||
    typeof item.payload !== "string" ||
    !formats.includes(item.format)
  )
    throw new Error(tr("快捷指令配置无效"));
  binaryInput(item.format, item.payload);
  if (item.payloadTemplate && supportsPayloadTemplate(item.format)) {
    validateTemplateSyntax(item.format, item.payload);
  } else if (item.format === "JSON" && item.payload) {
    try {
      JSON.parse(item.payload);
    } catch {
      throw new Error(tr("JSON 格式有误，请检查后保存"));
    }
  }
}

export function parseCommands(raw: unknown): QuickCommand[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error(tr("快捷指令列表无效"));
  return raw.map((item) => {
    validateCommand(item);
    return newCommand(item);
  });
}

export function loadDemoCommands(id: string) {
  try {
    return parseCommands(
      JSON.parse(localStorage.getItem(`mqdesk.quick.${id}`) ?? "[]"),
    );
  } catch {
    return [];
  }
}
