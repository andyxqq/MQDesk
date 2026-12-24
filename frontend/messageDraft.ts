import type { Message } from "./desktop";
import { binaryInput, displayPayload, type PayloadFormat } from "./payload";

export type ComposerDraft = {
  target: string;
  literalTopic: boolean;
  body: string;
  payloadTemplate: boolean;
  format: PayloadFormat;
  qos: number;
  retain: boolean;
};

export function messageDraft(m: Message): ComposerDraft | null {
  let format = m.format;
  let body = m.text;
  if (m.binary) {
    try {
      const raw = binaryInput("Base64", m.binary);
      if (!raw || (m.size != null && raw.length !== m.size)) return null;
    } catch {
      return null;
    }
    format = format === "Hex" ? "Hex" : "Base64";
    body = displayPayload(m, format);
  } else {
    if (typeof body !== "string") return null;
    const bytes = new TextEncoder().encode(body);
    if (m.size != null && bytes.length !== m.size) return null;
    if (format === "Hex" || format === "Base64") {
      body = displayPayload(m, format);
    } else if (!format) {
      try {
        JSON.parse(body);
        format = "JSON";
      } catch {
        format = "Text";
      }
    }
  }
  return {
    target: m.topic,
    literalTopic: m.topic.includes("${"),
    body,
    // Always treat filled messages as literal payloads so ${...} is never re-expanded.
    payloadTemplate: false,
    format,
    qos: m.qos,
    retain: false,
  };
}

export function snapshotDraft({
  target,
  literalTopic,
  body,
  payloadTemplate,
  format,
  qos,
  retain,
}: ComposerDraft): ComposerDraft {
  return { target, literalTopic, body, payloadTemplate, format, qos, retain };
}
