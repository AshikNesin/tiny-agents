import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { subscribeSse } from "../sse";
import { errorMessage } from "../errors";
import { RESOURCE_MUTATION, useResource } from "../../queries/resource";
import { harnessOf, useCodeStore } from "../../store/code";
import { turnStarts, type TurnStart } from "./transcript";
import { codeKeys } from "./keys";
import {
  codeStreams,
  type ThreadSendBody,
  type ThreadSettingsBody,
} from "../../../shared/api/code";
import {
  codeApi,
  type BackgroundJob,
  type CodeThreadEvent,
  type HarnessInfo,
  type QueuedMessage,
  type RecoveryAction,
  type RequestAnswer,
  type ThreadSettings,
  type ThreadSnapshot,
  type ThreadSummary,
  type TranscriptItem,
} from "./api";

interface ThreadState {
  loaded: boolean;
  error: string | null;
  thread: ThreadSummary | null;
  items: TranscriptItem[];
  settings: ThreadSettings | null;
  queued: QueuedMessage[];
  jobs: BackgroundJob[];
  children: ThreadSummary[];
  working: boolean;
  context: { used: number; max?: number };
  costUsd: number;
  partialText: string;
  partialThinking: string;
  cursor: number;
  reload(): Promise<void>;
  setSettings(settings: ThreadSettings): void;
}

interface Data {
  thread: ThreadSummary | null;
  order: string[];
  byId: Map<string, TranscriptItem>;
  settings: ThreadSettings | null;
  queued: QueuedMessage[];
  jobs: BackgroundJob[];
  children: ThreadSummary[];
  working: boolean;
  context: { used: number; max?: number };
  costUsd: number;
  partialText: string;
  partialThinking: string;
  cursor: number;
}

const EMPTY: Data = {
  thread: null,
  order: [],
  byId: new Map(),
  settings: null,
  queued: [],
  jobs: [],
  children: [],
  working: false,
  context: { used: 0 },
  costUsd: 0,
  partialText: "",
  partialThinking: "",
  cursor: 0,
};

function fromSnapshot(snapshot: ThreadSnapshot): Data {
  return {
    thread: snapshot.thread,
    order: snapshot.items.map((i) => i.id),
    byId: new Map(snapshot.items.map((i) => [i.id, i])),
    settings: snapshot.settings,
    queued: snapshot.queued,
    jobs: snapshot.jobs,
    children: snapshot.children,
    working: snapshot.thread.working,
    context: snapshot.context,
    costUsd: snapshot.costUsd,
    partialText: "",
    partialThinking: "",
    cursor: snapshot.thread.cursor,
  };
}

export function applyThreadEvent(data: Data, event: CodeThreadEvent): Data {
  switch (event.type) {
    case "snapshot":
      return fromSnapshot(event.snapshot);
    case "items": {
      const byId = new Map(data.byId);
      const order = [...data.order];
      for (const item of event.items) {
        if (!byId.has(item.id)) order.push(item.id);
        byId.set(item.id, item);
      }
      const done = event.items.some((i) => i.kind === "assistant" || i.kind === "turn");
      return {
        ...data,
        byId,
        order,
        cursor: Math.max(data.cursor, event.cursor),
        ...(done ? { partialText: "", partialThinking: "" } : {}),
      };
    }
    case "thread":
      return { ...data, thread: event.thread, cursor: Math.max(data.cursor, event.thread.cursor) };
    case "partial":
      return { ...data, partialText: event.text, partialThinking: event.thinking };
    case "state":
      return {
        ...data,
        working: event.working,
        ...(event.context ? { context: event.context } : {}),
        ...(event.queued ? { queued: event.queued } : {}),
        ...(event.jobs ? { jobs: event.jobs } : {}),
        ...(event.settings ? { settings: event.settings } : {}),
        ...(event.costUsd !== undefined ? { costUsd: event.costUsd } : {}),
        ...(event.working ? {} : { partialText: "", partialThinking: "" }),
        thread: data.thread ? { ...data.thread, working: event.working } : data.thread,
      };
    default:
      return data;
  }
}

function useThreadStream(id: string): ThreadState {
  const [data, setData] = useState<Data>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(id);
  useEffect(() => {
    current.current = id;
  }, [id]);

  const reload = useCallback(async () => {
    const forId = id;
    try {
      const snapshot = await codeApi.get({ params: { id: forId } });
      if (current.current !== forId) return;
      setData(fromSnapshot(snapshot));
      setError(null);
    } catch (err) {
      if (current.current === forId) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (current.current === forId) setLoaded(true);
    }
  }, [id]);

  useEffect(() => {
    setData(EMPTY);
    setLoaded(false);
    setError(null);
    const connection = subscribeSse(codeStreams.threadEvents, {
      params: { id },
      onEvent(event) {
        if (event.type === "error") {
          setError(event.message);
          return;
        }
        if (event.type === "snapshot") {
          setLoaded(true);
          setError(null);
        }
        setData((prev) => applyThreadEvent(prev, event));
      },
      onRefused: (status) => setError(`SSE ${status}`),
    });
    return () => connection.close();
  }, [id]);

  const setSettings = useCallback(
    (settings: ThreadSettings) => setData((prev) => ({ ...prev, settings })),
    [],
  );

  return {
    loaded,
    error,
    thread: data.thread,
    items: data.order.map((key) => data.byId.get(key)!).filter(Boolean),
    settings: data.settings,
    queued: data.queued,
    jobs: data.jobs,
    children: data.children,
    working: data.working,
    context: data.context,
    costUsd: data.costUsd,
    partialText: data.partialText,
    partialThinking: data.partialThinking,
    cursor: data.cursor,
    reload,
    setSettings,
  };
}

export interface ThreadRow {
  row: ThreadSummary | undefined;
  harness: HarnessInfo | undefined;
  error: string | null;
}

export function useThreadRow(id: string | undefined): ThreadRow {
  const threads = useCodeStore((s) => s.threads);
  const harnesses = useCodeStore((s) => s.harnesses);
  const listed = id ? threads?.find((row) => row.id === id) : undefined;
  const unlisted = useResource(
    codeKeys.thread(id),
    async () => (await codeApi.get({ params: { id: id! } })).thread,
    "Could not open this thread.",
    { enabled: Boolean(id) && threads !== null && !listed },
  );
  const row = listed ?? unlisted.latest;
  return {
    row,
    harness: row ? harnessOf(harnesses, row.instanceId) : undefined,
    error: unlisted.loadError,
  };
}

const NO_ROWS: ThreadSummary[] = [];
const SEEN_AFTER_MS = 600;

function useMarkSeen(id: string, cursor: number) {
  const patchList = useCodeStore((s) => s.patch);
  const client = useQueryClient();
  const { mutate: markSeen } = useMutation({
    mutationFn: (seen: { id: string; cursor: number }) =>
      codeApi.markSeen({ params: { id: seen.id }, body: { cursor: seen.cursor } }),
    onSuccess: (_done, seen) => client.invalidateQueries({ queryKey: codeKeys.thread(seen.id) }),
    ...RESOURCE_MUTATION,
  });
  useEffect(() => {
    if (!cursor) return;
    const mark = () => {
      if (document.visibilityState !== "visible") return;
      patchList(id, { unread: false, followed: true });
      markSeen({ id, cursor });
    };
    const timer = setTimeout(mark, SEEN_AFTER_MS);
    document.addEventListener("visibilitychange", mark);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", mark);
    };
  }, [id, cursor, patchList, markSeen]);
}

async function attempt(what: string, action: () => Promise<unknown>): Promise<boolean> {
  try {
    await action();
    return true;
  } catch (error) {
    toast.error(errorMessage(error, `Could not ${what}.`));
    return false;
  }
}

export interface CodeThread extends ThreadState {
  row: ThreadSummary | undefined;
  listRow: ThreadSummary | undefined;
  rows: ThreadSummary[];
  starts: TurnStart[];
  send(body: ThreadSendBody): Promise<void>;
  stop(): Promise<boolean>;
  stopSubagent(childId: string): Promise<boolean>;
  killJob(jobId: string): Promise<boolean>;
  actOnQueued(qid: string, action: "send" | "cancel", what: string): Promise<boolean>;
  recover(action: RecoveryAction): Promise<boolean>;
  respond(requestId: string, answer: RequestAnswer): Promise<void>;
  rewind(startId: string, text: string): Promise<void>;
  retry(startId: string): Promise<boolean>;
  compact(): Promise<boolean>;
  changeSettings(change: ThreadSettingsBody, note?: string): Promise<boolean>;
}

export function useCodeThread(
  id: string,
  harness: HarnessInfo,
  onReplaced?: () => void,
): CodeThread {
  const state = useThreadStream(id);
  const rows = useCodeStore((s) => s.threads) ?? NO_ROWS;
  const listRow = rows.find((r) => r.id === id);
  useMarkSeen(id, state.cursor);
  const { items, working, setSettings } = state;
  const starts = useMemo(() => turnStarts(items), [items]);
  const replaced = useRef(onReplaced);
  useEffect(() => {
    replaced.current = onReplaced;
  });

  const actions = useMemo(() => {
    const rewind = async (startId: string, text: string) => {
      const turn = starts.findIndex((start) => start.id === startId);
      if (turn < 0) return;
      const result = await codeApi.rewind({
        params: { id },
        body: { at: starts[turn]!.at, turn, turns: starts.length, text },
      });
      replaced.current?.();
      toast.success(
        result.filesRestored
          ? "Went back to before that turn, files included"
          : "Went back to before that turn; the files were left as they are",
        {
          action: {
            label: "Undo",
            onClick: () =>
              void codeApi
                .undoRewind({ params: { id }, body: { replaced: result.replaced } })
                .then(() => replaced.current?.())
                .catch((error: unknown) => toast.error(errorMessage(error, "Could not undo."))),
          },
        },
      );
    };
    return {
      send: async (body: ThreadSendBody) => {
        await codeApi.send({ params: { id }, body });
      },
      stop: () => attempt(`stop ${harness.label}`, () => codeApi.interrupt({ params: { id } })),
      stopSubagent: (childId: string) =>
        attempt("stop the subagent", () => codeApi.interrupt({ params: { id: childId } })),
      killJob: (jobId: string) =>
        attempt("kill the job", () => codeApi.killJob({ params: { id, job: jobId } })),
      actOnQueued: (qid: string, action: "send" | "cancel", what: string) =>
        attempt(what, () => codeApi.queued({ params: { id, qid, action } })),
      recover: (action: RecoveryAction) =>
        attempt(action, () => codeApi.recover({ params: { id }, body: { action } })),
      respond: async (requestId: string, answer: RequestAnswer) => {
        await codeApi.respond({ params: { id, rid: requestId }, body: answer });
      },
      rewind,
      retry: async (startId: string) => {
        const start = starts.find((candidate) => candidate.id === startId);
        return start ? attempt("run it again", () => rewind(startId, start.text)) : false;
      },
      compact: () =>
        attempt("compact", async () => {
          await codeApi.send({ params: { id }, body: { message: "/compact", queue: working } });
          toast.success("Compacting the context");
        }),
      changeSettings: (change: ThreadSettingsBody, note = "Takes effect on the next turn") =>
        attempt("change the settings", async () => {
          setSettings(await codeApi.settings({ params: { id }, body: change }));
          toast.success(note);
        }),
    };
  }, [id, harness.label, starts, working, setSettings]);

  return {
    ...state,
    row: state.thread ?? listRow,
    listRow,
    rows,
    starts,
    ...actions,
  };
}
