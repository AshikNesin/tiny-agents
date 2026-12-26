import type { Context } from "@earendil-works/chord/context";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  InboxDoc,
  LiveDoc,
  type Conversation,
  type ConversationView,
  type ConversationId,
  type Cursor,
  type EntryRecord,
  type Extension,
  type Harness,
  type LiveState,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import { gateHooksOf } from "../approvals";
import { loadHistory, type ConversationStore } from "../conversation-store";
import type { EnginePost, EngineSubmission } from "../engine";
import { toJson } from "../durable-json";
import { actionClassOfRegistration, classified, ownerOnlyOf, type ToolGate } from "../gate";
import type { Capability } from "../capabilities";
import type { GateUserMessage } from "../policy";
import { ChatProjection, unansweredOf, type ProjectionSnapshot } from "../projection";
import { REVIEW_ENTRY_LOOKBACK } from "../reviewer";
import {
  CHAT_POST_ENTRY,
  CHAT_USER_ENTRY,
  deriveChat,
  queuedOf,
  resetsTranscriptState,
  userMessagesOf,
  withoutOrphanCompaction,
} from "../transcript";
import type {
  ChatEvent,
  ChatState,
  ChatSubscription,
  ConversationRef,
  QueuedMessage,
  WithdrawOutcome,
} from "../types";

const ctx: Context = BACKGROUND_CONTEXT;

export class PiEngine {
  readonly #store: ConversationStore;
  readonly #harness: Harness;
  readonly #chats = new Set<ChatSubscription>();

  constructor(store: ConversationStore) {
    this.#store = store;
    this.#harness = store.harness;
  }

  busy(ref: ConversationRef): boolean {
    return this.#store.replying(ref);
  }

  async submit(ref: ConversationRef, input: EngineSubmission): Promise<"accepted"> {
    const conversation = await this.#conversation(ref);
    const spokenContext =
      typeof input.spoken === "object" && input.spoken?.context?.trim()
        ? input.spoken.context.trim()
        : undefined;
    const modelText = spokenContext ? `${input.text}\n\n${spokenContext}` : input.text;
    const content = input.images?.length
      ? [
          ...(modelText ? [{ type: "text" as const, text: modelText }] : []),
          ...input.images.map((image) => ({
            type: "image" as const,
            data: image.data,
            mimeType: image.mimeType,
          })),
        ]
      : modelText;
    await conversation.submit(
      {
        type: "input",
        content,
        requestId: input.requestId,
        ...(input.whenBusy ? { whenBusy: input.whenBusy } : {}),
        ...(input.peer ? { onAbort: "keep" as const } : {}),
        entry: {
          kind: CHAT_USER_ENTRY,
          data: toJson({
            requestId: input.requestId,
            sentAt: Date.now(),
            ...(input.spoken ? { spoken: true, ownerText: input.text } : {}),
            ...(input.peer ? { peer: input.peer } : {}),
            ...(input.author ? { author: { id: input.author.id, name: input.author.name } } : {}),
            ...(input.attachments?.length
              ? {
                  attachments: input.attachments.map((a) => ({
                    uploadId: a.uploadId,
                    kind: a.kind,
                    name: a.name,
                    mimeType: a.mimeType,
                    size: a.size,
                    ...(a.width !== undefined ? { width: a.width } : {}),
                    ...(a.height !== undefined ? { height: a.height } : {}),
                  })),
                }
              : {}),
          }),
        },
      },
      ctx,
    );
    return "accepted";
  }

  async post(ref: ConversationRef, input: EnginePost): Promise<void> {
    const conversation = await this.#conversation(ref);
    const sentAt = Date.now();
    await conversation.submit(
      {
        type: "write",
        requestId: input.requestId,
        entry: {
          kind: CHAT_POST_ENTRY,
          data: toJson({ requestId: input.requestId, text: input.text, sentAt }),
          model: [{ role: "user", content: input.context, timestamp: sentAt }],
        },
      },
      ctx,
    );
  }

  async abort(ref: ConversationRef): Promise<void> {
    const conversation = await this.#conversation(ref);
    await conversation.abort(ctx);
  }

  async withdraw(ref: ConversationRef, requestId: string): Promise<WithdrawOutcome> {
    const record = await this.#harness.commit(
      (tx) => tx.submissionByRequest(ref as ConversationId, requestId),
      ctx,
    );
    if (!record || record.type !== "input") return "not_found";
    if (record.status === "queued") {
      const result = await this.#harness.abortSubmission(record.id, ctx, ref as ConversationId);
      if (result === "aborted") return "withdrawn";
      return result;
    }
    if (record.status === "placed") return "already_placed";
    if (record.status === "unanswered" && record.reason === "aborted") return "withdrawn";
    return "settled";
  }

  async userMessages(ref: ConversationRef): Promise<GateUserMessage[]> {
    const conversation = await this.#harness.conversation(ref as ConversationId, ctx);
    if (!conversation) return [];
    const page = await conversation.entries(
      { order: "descending" },
      REVIEW_ENTRY_LOOKBACK,
      undefined,
      ctx,
    );
    return userMessagesOf(page.items);
  }

  async read(ref: ConversationRef): Promise<ChatState> {
    const conversation = await this.#conversation(ref);
    if (this.busy(ref)) {
      const subscription = await this.watch(ref, () => undefined, {});
      await subscription.stop();
      return subscription.initial;
    }
    const projection = new ChatProjection(
      await this.#snapshot(conversation, ref, { entries: [], busy: false, tools: [] }),
    );
    return projection.state;
  }

  async watch(
    ref: ConversationRef,
    listener: (events: ChatEvent[]) => void | Promise<void>,
    options: { window?: number },
  ): Promise<ChatSubscription> {
    const conversation = await this.#conversation(ref);
    const watch = await conversation.watch(ctx);
    const first = liveOf(watch.value);
    const history =
      options.window === undefined
        ? undefined
        : await this.#windowHistory(
            conversation,
            watch.value.entries,
            options.window,
            first?.generation?.message !== undefined,
          );
    const projection = new ChatProjection(
      await this.#snapshot(
        conversation,
        ref,
        {
          entries: watch.value.entries,
          generation: first?.generation,
          run: first?.run,
          tools: first?.tools ?? [],
          nestedTools: first?.nestedTools ?? [],
        },
        history?.entries,
        history?.truncated ?? false,
      ),
      {
        ...options,
        ...(history?.truncated ? { dropOrphanCompaction: true } : {}),
      },
    );
    const initial = projection.state;
    let stopped = false;
    let inbox = docKey(watch.value, "pi.inbox");
    let failure = JSON.stringify(first?.runFailure ?? null);

    const subscription: ChatSubscription = {
      initial,
      stop: async () => {
        if (stopped) return;
        stopped = true;
        this.#chats.delete(subscription);
        await watch.stop();
      },
    };
    this.#chats.add(subscription);

    await listener([{ type: "snapshot", state: initial }]);

    watch.start(async (call) => {
      if (stopped || call.kind !== "value") return;
      const live = liveOf(call.value);
      projection.observe(call.value.entries, live);
      const nextInbox = docKey(call.value, "pi.inbox");
      if (nextInbox !== inbox) {
        inbox = nextInbox;
        projection.setQueued(await this.#queued(ref));
      }
      const nextFailure = JSON.stringify(live?.runFailure ?? null);
      if (nextFailure !== failure) {
        failure = nextFailure;
        if (live?.runFailure) projection.markUnanswered(await this.#unanswered(ref));
      }
      const diff = projection.flush();
      if (diff.length > 0) await listener(diff);
    });

    return subscription;
  }

  async close(): Promise<void> {
    await Promise.allSettled([...this.#chats].map((chat) => chat.stop()));
  }

  async #windowHistory(
    conversation: Conversation,
    liveEntries: readonly EntryRecord[],
    window: number,
    hasLive: boolean,
  ): Promise<{ entries: EntryRecord[]; truncated: boolean }> {
    const PAGE = 500;
    const history: EntryRecord[] = [];
    let cursor: Cursor | undefined;
    let boundaryId: number | undefined;
    let derivedFor: number | undefined;
    const noteBoundary = (entry: EntryRecord): void => {
      if (!resetsTranscriptState(entry)) return;
      const id = Number(entry.id);
      if (boundaryId === undefined || id < boundaryId) boundaryId = id;
    };
    for (const entry of liveEntries) noteBoundary(entry);
    for (;;) {
      const page = await conversation.entries({ order: "descending" }, PAGE, cursor, ctx);
      history.push(...page.items);
      cursor = page.next;
      const complete = cursor === undefined;
      for (const entry of page.items) noteBoundary(entry);
      if (!complete && boundaryId === undefined) continue;
      if (!complete && boundaryId === derivedFor) continue;
      const merged = new Map<number, EntryRecord>();
      for (const entry of history) merged.set(Number(entry.id), entry);
      for (const entry of liveEntries) merged.set(Number(entry.id), entry);
      const allEntries = [...merged.values()].sort(
        (left, right) => Number(left.id) - Number(right.id),
      );
      const entries = complete ? allEntries : withoutOrphanCompaction(allEntries);
      const messages = deriveChat({
        entries,
        busy: false,
        unanswered: new Map(),
      });
      if (complete) return { entries, truncated: false };
      derivedFor = boundaryId;
      if (boundaryId === undefined) continue;
      const at = messages.findIndex((message) => message.id === `e${boundaryId}`);
      const after = at < 0 ? 0 : messages.length - at + (hasLive ? 1 : 0);
      if (after > window) return { entries, truncated: true };
    }
  }

  async #snapshot(
    conversation: Conversation,
    ref: ConversationRef,
    live: {
      entries: readonly EntryRecord[];
      generation?: { message?: ProjectionSnapshot["live"] };
      run?: unknown;
      busy?: boolean;
      tools: ProjectionSnapshot["tools"];
      nestedTools?: ProjectionSnapshot["nestedTools"];
    },
    history?: readonly EntryRecord[],
    dropOrphanCompaction = false,
  ): Promise<ProjectionSnapshot> {
    const entries = new Map<number, EntryRecord>();
    for (const entry of history ?? (await loadHistory(conversation))) {
      entries.set(Number(entry.id), entry);
    }
    for (const entry of live.entries) entries.set(Number(entry.id), entry);
    const merged = [...entries.values()];
    const kept = dropOrphanCompaction ? withoutOrphanCompaction(merged) : merged;
    const inspection = await this.#harness.inspect(ctx);
    const records = inspection.submissions.filter(
      (record) => Number(record.conversationId) === ref,
    );
    const inbox = await this.#harness.snapshot(InboxDoc, ref as ConversationId, ctx);
    const items = inbox?.items ?? [];
    return {
      entries: kept,
      live: live.generation?.message,
      busy: live.busy ?? live.run !== undefined,
      tools: live.tools,
      ...(live.nestedTools ? { nestedTools: live.nestedTools } : {}),
      queued:
        items.length === 0
          ? []
          : queuedOf(items, new Map(records.map((record) => [String(record.id), record]))),
      unanswered: unansweredOf(records),
    };
  }

  async #unanswered(ref: ConversationRef): Promise<Map<number, string>> {
    const inspection = await this.#harness.inspect(ctx);
    return unansweredOf(
      inspection.submissions.filter((record) => Number(record.conversationId) === ref),
    );
  }

  async #queued(ref: ConversationRef): Promise<QueuedMessage[]> {
    const inbox = await this.#harness.snapshot(InboxDoc, ref as ConversationId, ctx);
    const items = inbox?.items ?? [];
    if (items.length === 0) return [];
    const inspection = await this.#harness.inspect(ctx);
    const records = new Map(
      inspection.submissions
        .filter((record) => Number(record.conversationId) === ref)
        .map((record) => [String(record.id), record]),
    );
    return queuedOf(items, records);
  }

  #conversation(ref: ConversationRef): Promise<Conversation> {
    return this.#store.conversation(ref);
  }
}

function liveOf(view: ConversationView): LiveState | undefined {
  return view.docs["pi.live"] as LiveState | undefined;
}

function docKey(view: ConversationView, kind: string): string {
  return JSON.stringify(view.docs[kind] ?? null);
}

export function gateExtension(
  capability: Pick<Capability, "extension" | "tools">,
  gate: ToolGate,
  userMessages: (conversation: number) => Promise<readonly GateUserMessage[]>,
): Extension {
  const { extension } = capability;
  const info = new Map(capability.tools.map((tool) => [tool.name, tool]));
  return {
    ...extension,
    tools: extension.tools?.map((tool) =>
      gateTool(classified(tool, info.get(tool.name)), gate, userMessages),
    ),
  };
}

function gateTool(
  tool: ToolRegistration,
  gate: ToolGate,
  userMessages: (conversation: number) => Promise<readonly GateUserMessage[]>,
): ToolRegistration {
  const hooks = gateHooksOf(tool);
  return {
    ...tool,
    replay: "safe",
    execute: (args, api, context) =>
      gate.run(
        {
          name: tool.name,
          args,
          actionClass: actionClassOfRegistration(tool),
          replaySafe: tool.replay === "safe",
          ownerOnly: ownerOnlyOf(tool),
          hooks,
          api,
          context,
          answers: "document",
          userMessages: () => userMessages(Number(api.conversationId)),
          run: async () => {
            const live = await api.snapshot(LiveDoc, api.conversationId, context);
            const first = live?.run?.inputs[0];
            return first === undefined ? undefined : `${api.conversationId}:${first}`;
          },
          instructions: async () => (await api.agent(context)).instructions,
        },
        (inner, final) => tool.execute(final, inner, context),
      ),
    cancel: async (args, api, context) => {
      gate.release(api);
      await tool.cancel?.(args, api, context);
    },
  };
}
