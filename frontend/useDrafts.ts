import { useState, useRef, useEffect } from "react";

import { type ComposerDraft } from "./messageDraft";

import { saveBrowserDraft, saveDraft, isDesktop, type Draft } from "./desktop";

import { tr } from "./i18n";
import { Connection } from "./workspace";

type Props = {
  patchProfile: (id: string, data: Partial<Connection>) => void;
  c: Connection;
  connectionsRef: React.RefObject<Connection[]>;
  tell: (message: string) => void;
};

export function useDrafts({ patchProfile, c, connectionsRef, tell }: Props) {
  const [undoFill, setUndoFill] = useState<ComposerDraft | null>(null);
  const draftTimer = useRef(0);
  const draftPending = useRef<{ id: string; draft: Draft } | null>(null);
  const patch = (data: Partial<Connection>) => {
    if (data.target !== undefined && data.literalTopic === undefined)
      data = { ...data, literalTopic: false };
    patchProfile(c.id, data);
    if (
      c.id &&
      (["target", "body", "payloadTemplate", "format", "qos", "retain"] as const).some(
        (key) => key in data,
      )
    ) {
      setUndoFill(null);
      scheduleDraftSave({
        literalTopic: data.literalTopic ?? c.literalTopic,
        payloadTemplate: data.payloadTemplate ?? c.payloadTemplate,
        profileId: c.id,
        topic: data.target ?? c.target,
        payload: data.body ?? c.body,
        format: data.format ?? c.format,
        qos: data.qos ?? c.qos,
        retain: data.retain ?? c.retain,
        updatedAt: Date.now(),
      });
    }
  };
  function scheduleDraftSave(draft: Draft) {
    draftPending.current = { id: draft.profileId, draft };
    window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      void flushDraft();
    }, 300);
  }
  async function flushDraft() {
    window.clearTimeout(draftTimer.current);
    draftTimer.current = 0;
    const pending = draftPending.current;
    if (!pending) return;
    draftPending.current = null;
    const profile = connectionsRef.current.find((item) => item.id === pending.id);
    if (!profile) return;
    try {
      if (profile.real && isDesktop) await saveDraft(pending.draft);
      else saveBrowserDraft(pending.draft);
    } catch (error) {
      tell(tr("保存草稿失败：{{error}}", { error: String(error) }));
    }
  }
  useEffect(() => {
    const flush = () => {
      void flushDraft();
    };
    window.addEventListener("beforeunload", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("pagehide", flush);
      void flushDraft();
    };
  }, []);
  function discardDraft(id: string) {
    if (draftPending.current?.id !== id) return;
    draftPending.current = null;
    window.clearTimeout(draftTimer.current);
    draftTimer.current = 0;
  }
  return { patch, setUndoFill, flushDraft, discardDraft, undoFill };
}
