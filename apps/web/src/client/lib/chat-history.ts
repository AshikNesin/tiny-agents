import type { ChatMessage } from "./chat-types";

export interface LastTurn {
  at: string;
  text: string;
}

function savedOrder(id: string): number | undefined {
  const match = /^e(\d+)$/.exec(id);
  return match ? Number(match[1]) : undefined;
}

function order(id: string): number {
  return savedOrder(id) ?? Number.POSITIVE_INFINITY;
}

const isSaved = (id: string) => savedOrder(id) !== undefined;

export function mergeSnapshot(
  previous: { messages: ChatMessage[]; hasMore?: boolean },
  snapshot: { messages: ChatMessage[]; hasMore?: boolean },
): { messages: ChatMessage[]; hasMore: boolean } {
  const first = snapshot.messages[0];
  if (!snapshot.hasMore || !first) {
    return { messages: snapshot.messages, hasMore: Boolean(snapshot.hasMore) };
  }
  const older = previous.messages.filter((m) => order(m.id) < order(first.id));
  if (older.length === 0) return { messages: snapshot.messages, hasMore: true };
  return { messages: [...older, ...snapshot.messages], hasMore: previous.hasMore ?? true };
}

export function prependOlder(
  messages: ChatMessage[],
  page: { messages: ChatMessage[]; hasMore: boolean },
): { messages: ChatMessage[]; hasMore: boolean } {
  const loaded = new Set(messages.map((m) => m.id));
  return {
    messages: [...page.messages.filter((m) => !loaded.has(m.id)), ...messages],
    hasMore: page.hasMore,
  };
}

export function oldestEntryId(messages: ChatMessage[]): string | undefined {
  return messages.find((m) => isSaved(m.id))?.id;
}

export function lastTurn(messages: readonly ChatMessage[]): LastTurn | null {
  const resetAt = messages.findLastIndex(
    (message) => message.role === "marker" && message.marker === "reset",
  );
  const segment = resetAt >= 0 ? messages.slice(resetAt + 1) : messages;
  const last = segment.findLast(
    (message) => message.role === "user" && message.peer === undefined && isSaved(message.id),
  );
  return last ? { at: last.id, text: last.text } : null;
}
