import { useEffect, useState } from "react";
import type { ChatToolCall } from "./chat-types";
import type { OwnerActions } from "./owner-actions";

const written = new Map<string, Promise<string | null>>();

function noWrittenIntent(): null {
  return null;
}

export function useWrittenIntent(
  call: Pick<ChatToolCall, "id" | "taskId">,
  wanted: boolean,
  actions: Pick<OwnerActions, "approvalIntent"> | undefined,
): string | undefined {
  const ask = actions?.approvalIntent;
  const key = `${call.id}:${call.taskId}`;
  const [intent, setIntent] = useState<{ key: string; text: string } | null>(null);
  useEffect(() => {
    if (!wanted || !ask || call.taskId === undefined) return;
    let cancelled = false;
    let pending = written.get(key);
    if (!pending) {
      pending = ask(call.taskId).then((result) => result.intent, noWrittenIntent);
      written.set(key, pending);
    }
    void pending.then((text) => {
      if (text === null) written.delete(key);
      if (!cancelled && text) setIntent({ key, text });
    });
    return () => {
      cancelled = true;
    };
  }, [wanted, ask, key, call.taskId]);
  return intent?.key === key ? intent.text : undefined;
}
