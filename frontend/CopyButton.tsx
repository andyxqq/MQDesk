import { useEffect, useState } from "react";
import { Check, Copy, CopyPlus } from "lucide-react";
import { tr } from "./i18n";

export async function copyText(value: string, tell: (text: string) => void) {
  // CF_UNICODETEXT terminates at NUL. Never silently alter a payload.
  if (value.includes("\0")) {
    tell(tr("内容含 NUL 字符，无法无损复制，剪贴板未更改"));
    return false;
  }
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const area = document.createElement("textarea");
    const focus = document.activeElement;
    try {
      area.value = value;
      area.readOnly = true;
      area.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(area);
      area.select();
      if (document.execCommand("copy")) return true;
    } catch {
      // Both clipboard APIs failed.
    } finally {
      area.remove();
      if (focus instanceof HTMLElement) focus.focus();
    }
    tell(tr("请选中文本手动复制"));
    return false;
  }
}

export function CopyButton({
  label,
  text,
  tell,
}: {
  label: string;
  text: string;
  tell: (text: string) => void;
}) {
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(0), 1200);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    if (await copyText(text, tell)) setCopied((n) => n + 1);
    else setCopied(0);
  }
  return (
    <button
      onClick={copy}
      title={label}
      aria-label={label}
      className="copy-action"
    >
      {copied ? <Check /> : label === tr("复制全部") ? <CopyPlus /> : <Copy />}
      <span aria-live="polite">{copied ? tr("已复制") : label}</span>
    </button>
  );
}
