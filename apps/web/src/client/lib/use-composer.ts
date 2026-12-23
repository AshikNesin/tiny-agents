import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type RefObject,
  type SetStateAction,
  type SyntheticEvent,
} from "react";
import {
  activeSkillToken,
  canSend as draftCanSend,
  composerTextSchema,
  editText,
  EMPTY_TEXT,
  outgoing,
  putBackRefused,
  keepRefusedText,
  type ComposerDraft,
  type OutgoingDraft,
} from "./composer-draft";
import { prefersCoarsePointer } from "./composer-browser";
import { activeMentionToken } from "./mentions";
import { useStagedUploads, type StagedUpload, type StagedUploadsOptions } from "./staged-uploads";
import { useDraft } from "./use-draft";

export interface CaretToken {
  kind: "@" | "/";
  start: number;
  query: string;
}

export function tokenAt(text: string, caret: number): CaretToken | null {
  const mention = activeMentionToken(text, caret);
  if (mention) return { kind: "@", ...mention };
  const skill = activeSkillToken(text, caret);
  return skill ? { kind: "/", start: 0, query: skill.query } : null;
}

export type Delivery = "sent" | "kept";

export interface SuggestionMenu {
  open: boolean;
  active: number;
  hover(index: number): void;
  pick(index: number): void;
  keyDown(event: KeyboardEvent<HTMLTextAreaElement>): boolean;
}

interface ComposerOptions<Ref> {
  draftKey: string;
  uploads: StagedUploadsOptions<Ref>;
}

const BLUR_CLOSES_AFTER_MS = 100;

export function useSuggestionMenu<Token>(
  textarea: RefObject<HTMLTextAreaElement | null>,
  text: string,
  tokenAt: (text: string, caret: number) => Token | null,
) {
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(0);
  const [listMark, setListMark] = useState("");
  const pendingCaret = useRef<{ text: string; at: number } | null>(null);
  const blurTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(blurTimer.current), []);

  useLayoutEffect(() => {
    const target = pendingCaret.current;
    const box = textarea.current;
    if (!target || !box || box.value !== target.text) return;
    pendingCaret.current = null;
    box.setSelectionRange(target.at, target.at);
    if (document.activeElement !== box) box.focus();
  });

  const token = dismissed ? null : tokenAt(text, caret);

  const placeCaret = (text: string, at: number) => {
    clearTimeout(blurTimer.current);
    pendingCaret.current = { text, at };
    setCaret(at);
    setDismissed(false);
  };

  const menu = (keys: string[], choose: (index: number) => void): SuggestionMenu => {
    const mark = JSON.stringify([token, keys]);
    if (mark !== listMark) {
      setListMark(mark);
      setActive(0);
    }
    const count = token ? keys.length : 0;
    const current = Math.min(active, Math.max(0, count - 1));
    const pick = (index: number) => {
      choose(index);
      setDismissed(true);
    };
    return {
      open: count > 0,
      active: current,
      hover: setActive,
      pick,
      keyDown: (event) => {
        if (event.nativeEvent.isComposing) return true;
        if (count === 0) return false;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          setActive((current + (event.key === "ArrowDown" ? 1 : count - 1)) % count);
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          pick(current);
          return true;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          setDismissed(true);
          return true;
        }
        return false;
      },
    };
  };

  return {
    caret,
    token,
    placeCaret,
    menu,
    typed: (at: number) => {
      setCaret(at);
      setDismissed(false);
    },
    bind: {
      onSelect: (event: SyntheticEvent<HTMLTextAreaElement>) => {
        const at = event.currentTarget.selectionStart ?? 0;
        if (at === caret) return;
        setCaret(at);
        setDismissed(false);
      },
      onClick: () => setDismissed(false),
      onFocus: () => clearTimeout(blurTimer.current),
      onBlur: () => {
        blurTimer.current = setTimeout(() => setDismissed(true), BLUR_CLOSES_AFTER_MS);
      },
    },
  };
}

export function useComposer<Ref>({ draftKey, uploads: staging }: ComposerOptions<Ref>) {
  const stored = useDraft(draftKey, composerTextSchema, EMPTY_TEXT);
  const uploads = useStagedUploads(staging);
  const [tools, setToolsState] = useState<string[]>([]);
  const toolsMirror = useRef(tools);
  const pickedMeanwhile = useRef<Set<string> | null>(null);
  const inflight = useRef<Promise<unknown>>(Promise.resolve());
  const currentKey = useRef(draftKey);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const coarsePointer = useMemo(prefersCoarsePointer, []);

  const setTools = (change: SetStateAction<string[]>) => {
    const before = toolsMirror.current;
    const next = typeof change === "function" ? change(before) : change;
    const meanwhile = pickedMeanwhile.current;
    if (meanwhile) for (const name of next) if (!before.includes(name)) meanwhile.add(name);
    toolsMirror.current = next;
    setToolsState(next);
  };

  useEffect(() => {
    currentKey.current = draftKey;
    uploads.reset();
    setTools([]);
  }, [draftKey]);

  const draft: ComposerDraft<Ref> = { ...stored.value, staged: uploads.staged };
  const { caret, token, placeCaret, menu, typed, bind } = useSuggestionMenu(
    textarea,
    draft.text,
    tokenAt,
  );
  const sending = stored.submitting;

  const setText = (next: string, at?: number) => {
    stored.update((current) => editText(current, next));
    if (at !== undefined) placeCaret(next, at);
  };

  const send = async (
    deliver: (sent: OutgoingDraft<Ref>, tools: string[]) => Promise<Delivery>,
  ): Promise<Delivery | "busy"> => {
    const sent = outgoing(draft);
    const sentUploads = uploads.current();
    const sentTools = toolsMirror.current;
    const meanwhile = new Set<string>();
    pickedMeanwhile.current = meanwhile;
    const submitted = stored.submit(() => deliver(sent, sentTools), keepRefusedText);
    inflight.current = submitted;
    const outcome = await submitted.finally(() => {
      if (pickedMeanwhile.current === meanwhile) pickedMeanwhile.current = null;
    });
    if (outcome === "sent") {
      uploads.forget(sentUploads);
      setTools((current) =>
        current.filter((name) => !sentTools.includes(name) || meanwhile.has(name)),
      );
    }
    return outcome;
  };

  const putBack = (
    sent: OutgoingDraft<Ref>,
    sentTools: string[],
    restage: (ref: Ref) => Pick<StagedUpload<Ref>, "name" | "previewUrl">,
  ) => {
    const sentFrom = draftKey;
    const update = stored.update;
    void Promise.allSettled([inflight.current]).then(() => {
      update((current) => putBackRefused(current, sent));
      if (currentKey.current !== sentFrom) return;
      setTools((current) => [...new Set([...sentTools, ...current])]);
      uploads.restore(
        sent.attachments.map((ref) => ({
          key: crypto.randomUUID(),
          status: "done" as const,
          ref,
          ...restage(ref),
        })),
      );
    });
  };

  return {
    draft,
    update: stored.update,
    setText,
    placeCaret,
    clear: () => {
      stored.clear();
      uploads.reset();
      setTools([]);
    },
    uploads,
    tools,
    setTools,
    textarea,
    caret,
    token,
    menu,
    coarsePointer,
    isSendKey: (event: KeyboardEvent<HTMLTextAreaElement>) =>
      event.key === "Enter" &&
      !event.shiftKey &&
      !prefersCoarsePointer() &&
      !event.nativeEvent.isComposing,
    sending,
    canSend: draftCanSend(draft) && !sending,
    send,
    putBack,
    bind: {
      ref: textarea,
      value: draft.text,
      onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
        const next = event.target.value;
        stored.update((current) => editText(current, next));
        typed(event.target.selectionStart ?? next.length);
      },
      ...bind,
    },
  };
}
