import { describe, expect, it } from "vite-plus/test";
import type { SandboxConnection } from "@tiny-agents/sandbox";
import {
  createArtifactsToolkit,
  type ArtifactSources,
  type ArtifactBody,
  type ArtifactRef,
  type ArtifactSnapshot,
  type ArtifactStore,
} from "../../../../packages/agent/src/toolkits/artifacts";
import { applyEdits } from "../../../../packages/agent/src/toolkits/artifacts-edit";
import { kindOfName } from "../../../../packages/agent/src/toolkits/artifacts";
import {
  openTestRuntime,
  TEST_MODEL,
  fauxToolCall,
  fauxText,
  fauxAssistantMessage,
} from "../../../../packages/agent/src/testing";
import type { ChatEvent, ChatState, ChatToolCall } from "../../../../packages/agent/src/types";
import { until } from "../../fixtures/until";

function memoryStore(): ArtifactStore & {
  versions: Map<string, ArtifactBody[]>;
  seenBy: Map<string, number>;
} {
  const refs = new Map<string, ArtifactRef>();
  const versions = new Map<string, ArtifactBody[]>();
  const seenBy = new Map<string, number>();
  const snapshot = (slug: string, seq: number): ArtifactSnapshot | undefined => {
    const ref = refs.get(slug);
    const content = versions.get(slug)?.[seq - 1];
    return ref && content !== undefined ? { ...ref, seq, content } : undefined;
  };
  return {
    versions,
    seenBy,
    async create(conversation, input) {
      const slug = `art_00000${refs.size + 1}`;
      const ref: ArtifactRef = {
        id: `row-${refs.size + 1}`,
        slug,
        title: input.title,
        name: input.name,
        ...kindOfName(input.name),
        seq: 1,
      };
      refs.set(slug, ref);
      versions.set(slug, [input.content]);
      seenBy.set(`${conversation}:${slug}`, 1);
      return ref;
    },
    async commit(conversation, input) {
      const ref = refs.get(input.slug);
      if (!ref) return undefined;
      if (ref.seq !== input.baseSeq) return { stale: ref };
      const next = { ...ref, seq: ref.seq + 1, title: input.title ?? ref.title };
      refs.set(input.slug, next);
      versions.get(input.slug)!.push(input.content);
      seenBy.set(`${conversation}:${input.slug}`, next.seq);
      return { artifact: next };
    },
    async read(conversation, slug, seq) {
      const head = refs.get(slug)?.seq ?? 0;
      const found = snapshot(slug, seq ?? head);
      if (found && found.seq === head) seenBy.set(`${conversation}:${slug}`, head);
      return found;
    },
    async seen(conversation, slug) {
      return seenBy.get(`${conversation}:${slug}`);
    },
    async list() {
      return [...refs.values()];
    },
  };
}

function reduce(events: ChatEvent[]): ChatState | undefined {
  let state: ChatState | undefined;
  for (const event of events) {
    if (event.type === "snapshot") state = structuredClone(event.state);
    else if (state && event.type === "upsert") {
      const i = state.messages.findIndex((m) => m.id === event.message.id);
      if (i >= 0) state.messages[i] = event.message;
      else state.messages.push(event.message);
    } else if (state && event.type === "busy") state.busy = event.busy;
  }
  return state;
}

type Reply = ReturnType<typeof fauxAssistantMessage>;

async function chat(
  store: ArtifactStore,
  replies: (Reply | (() => Reply))[],
  options: { cataloged?: boolean; sources?: ArtifactSources } = {},
) {
  const queue = replies.map((entry) => () => {
    const message = typeof entry === "function" ? entry() : entry;
    return message.content.some((b) => b.type === "toolCall")
      ? { ...message, stopReason: "toolUse" as const }
      : message;
  });
  const events: ChatEvent[] = [];
  const respondWith = () => (queue.length > 1 ? queue.shift()! : queue[0]!)();
  const runtime = options.cataloged
    ? await openTestRuntime({
        storePath: ":memory:",
        capabilities: [createArtifactsToolkit(store, options.sources)],
        respondWith,
      })
    : await openTestRuntime({
        storePath: ":memory:",
        extensions: [createArtifactsToolkit(store, options.sources).extension],
        respondWith,
      });
  const ref = await runtime.createConversation({
    modelId: TEST_MODEL,
    systemPrompt: "",
    ...(options.cataloged
      ? { capabilities: { enabled: ["artifacts", "tools"], permissions: {} } }
      : {}),
  });
  const sub = await runtime.watchChat(ref, (batch) => {
    events.push(...batch);
  });
  await runtime.submit(ref, { requestId: "r1", text: "write it up" });
  const state = await until(() => {
    const latest = reduce(events);
    const replied = latest?.messages.some((m) => m.role === "assistant" && m.text);
    return latest && !latest.busy && replied && latest;
  }, "an assistant reply");
  await sub.stop();
  await runtime.close();
  const calls: ChatToolCall[] = state.messages.flatMap((m) => m.toolCalls ?? []);
  return { calls };
}

const PLAN = "# Plan\n\n- pack\n- fly\n- pack\n";

const card = (seq: number) => ({
  id: "row-1",
  slug: "art_000001",
  title: "Trip plan",
  kind: "markdown",
  seq,
});

async function seeded() {
  const store = memoryStore();
  await store.create("elsewhere", {
    idempotencyKey: "k",
    title: "Trip plan",
    name: "trip-plan.md",
    content: PLAN,
  });
  return store;
}

describe("artifact tools", () => {
  it("creates and edits an artifact, and the chat's tool calls point at each version", async () => {
    const store = memoryStore();
    const { calls } = await chat(store, [
      fauxAssistantMessage([
        fauxToolCall("artifact_write", { title: "Trip plan", name: "trip-plan.md", content: PLAN }),
      ]),
      fauxAssistantMessage([
        fauxToolCall("artifact_edit", {
          id: "art_000001",
          edits: [{ old_text: "- fly", new_text: "- take the train" }],
        }),
      ]),
      fauxAssistantMessage([fauxText("Done.")]),
    ]);

    expect(store.versions.get("art_000001")).toEqual([
      PLAN,
      "# Plan\n\n- pack\n- take the train\n- pack\n",
    ]);
    expect(calls.map((call) => [call.name, call.status, call.artifact, call.output])).toEqual([
      [
        "artifact_write",
        "done",
        card(1),
        'Saved art_000001 v1 "Trip plan" (trip-plan.md, 28 B, 5 lines). The owner sees it; don\'t repeat its content.',
      ],
      [
        "artifact_edit",
        "done",
        card(2),
        "Edited art_000001 to v2: 1 of 1 edits applied (lines 4).",
      ],
    ]);
  }, 15_000);

  it("shows the artifact card when the model reaches the tool through call_tool", async () => {
    const store = memoryStore();
    const { calls } = await chat(
      store,
      [
        fauxAssistantMessage([
          fauxToolCall("call_tool", {
            name: "artifact_write",
            arguments: { title: "Trip plan", name: "trip-plan.md", content: PLAN },
          }),
        ]),
        fauxAssistantMessage([fauxText("Done.")]),
      ],
      { cataloged: true },
    );

    expect(calls.map((call) => [call.name, call.status, call.artifact])).toEqual([
      ["call_tool", "done", card(1)],
    ]);
  }, 15_000);

  it("saves the edits that match, and shows the closest text for the one that does not", async () => {
    const store = await seeded();
    const { calls } = await chat(store, [
      fauxAssistantMessage([
        fauxToolCall("artifact_edit", {
          id: "art_000001",
          edits: [
            { old_text: "# Plan", new_text: "# Trip" },
            { old_text: "- flyy away", new_text: "- drive" },
          ],
        }),
      ]),
      fauxAssistantMessage([fauxText("Partly done.")]),
    ]);

    expect(store.versions.get("art_000001")?.[1]).toBe("# Trip\n\n- pack\n- fly\n- pack\n");
    expect(calls[0]!.status).toBe("done");
    expect(calls[0]!.artifact).toEqual(card(2));
    expect(calls[0]!.output).toBe(
      "Edited art_000001 to v2: 1 of 2 edits applied (lines 1).\n" +
        "Edit 2: old_text not found. Closest text is at lines 4-5:\n- fly\n- pack",
    );
  }, 15_000);

  it("refuses to replace an artifact whole until this chat has read its latest version", async () => {
    const store = await seeded();
    const { calls } = await chat(store, [
      fauxAssistantMessage([fauxToolCall("artifact_write", { id: "art_000001", content: "lost" })]),
      fauxAssistantMessage([fauxToolCall("artifact_read", { id: "art_000001" })]),
      fauxAssistantMessage([fauxToolCall("artifact_write", { id: "art_000001", content: "new" })]),
      fauxAssistantMessage([fauxText("Replaced.")]),
    ]);

    expect(calls.map((call) => call.status)).toEqual(["error", "done", "done"]);
    expect(calls[0]!.output).toBe(
      "art_000001 is at v1 and this chat hasn't read it. Read it with artifact_read, then write again, or change it with artifact_edit.",
    );
    expect(store.versions.get("art_000001")).toEqual([PLAN, "new"]);
  }, 15_000);

  it("refuses a whole write when the artifact changed after this chat saw it", async () => {
    const store = await seeded();
    const { calls } = await chat(store, [
      fauxAssistantMessage([fauxToolCall("artifact_read", { id: "art_000001" })]),
      () => {
        void store.commit("owner", {
          idempotencyKey: "owner-change",
          slug: "art_000001",
          baseSeq: 1,
          op: "rewrite",
          content: "the owner's version",
        });
        return fauxAssistantMessage([
          fauxToolCall("artifact_write", { id: "art_000001", content: "mine" }),
        ]);
      },
      fauxAssistantMessage([fauxText("Stopped.")]),
    ]);

    expect(calls.map((call) => call.status)).toEqual(["done", "error"]);
    expect(calls[1]!.output).toBe(
      "art_000001 is at v2: it changed after you saw v1. Read it, then write again, or change it with artifact_edit.",
    );
    expect(store.versions.get("art_000001")).toEqual([PLAN, "the owner's version"]);
  }, 15_000);

  it("lists artifacts with no id, and reads a window or the lines matching a search", async () => {
    const store = await seeded();
    const { calls } = await chat(store, [
      fauxAssistantMessage([fauxToolCall("artifact_read", {})]),
      fauxAssistantMessage([
        fauxToolCall("artifact_read", { id: "art_000001", offset: 3, limit: 2 }),
      ]),
      fauxAssistantMessage([fauxToolCall("artifact_read", { id: "art_000001", search: "fly" })]),
      fauxAssistantMessage([fauxText("Read.")]),
    ]);

    expect(calls[0]!.output).toBe('art_000001 v1 "Trip plan" trip-plan.md');
    expect(calls[1]!.output).toContain(
      "- pack\n- fly\n\n[Lines 3-4 of 5. Pass offset 5 to read on.]",
    );
    expect(calls[2]!.output).toContain('1 line match "fly".\n--- lines 1-5\n# Plan');
  }, 15_000);
});

function fakeSandbox(files: Record<string, string | Buffer>) {
  const disk = new Map(Object.entries(files).map(([k, v]) => [k, Buffer.from(v)]));
  const sandbox = {
    host: "fake",
    async readFile(path: string) {
      const bytes = disk.get(path);
      if (!bytes) throw new Error(`No such file: ${path}`);
      return { bytes, size: bytes.length, truncated: false };
    },
    async writeFile(path: string, content: string | Uint8Array) {
      disk.set(path, Buffer.from(content));
    },
  } as unknown as SandboxConnection;
  return { sandbox, disk };
}

const REPORT = "<!doctype html>\n<h1>Q3</h1>\n<p>Revenue up.</p>\n";

describe("artifacts by reference", () => {
  it("saves a sandbox file as an artifact without the model retyping it", async () => {
    const store = memoryStore();
    const { sandbox } = fakeSandbox({ "/work/q3.html": REPORT });
    const { calls } = await chat(
      store,
      [
        fauxAssistantMessage([
          fauxToolCall("artifact_write", { title: "Q3 report", from: "/work/q3.html" }),
        ]),
        fauxAssistantMessage([fauxText("Published.")]),
      ],
      { sources: { sandbox } },
    );

    expect(store.versions.get("art_000001")).toEqual([REPORT]);
    expect(calls[0]!.output).toBe(
      'Saved art_000001 v1 "Q3 report" (q3.html, 47 B, 3 lines) from /work/q3.html. The owner sees it; don\'t repeat its content.',
    );
    expect(calls[0]!.artifact).toMatchObject({ kind: "html", seq: 1 });
  }, 15_000);

  it("saves an attachment's text, and copies an artifact into the sandbox", async () => {
    const store = memoryStore();
    const { sandbox, disk } = fakeSandbox({});
    const attachments = {
      async original(_conversation: number, uploadId: string) {
        return uploadId === "up1"
          ? { name: "notes.md", bytes: new TextEncoder().encode(PLAN) }
          : undefined;
      },
    };
    const { calls } = await chat(
      store,
      [
        fauxAssistantMessage([
          fauxToolCall("artifact_write", { title: "Trip plan", from: "attachment:up1" }),
        ]),
        fauxAssistantMessage([
          fauxToolCall("artifact_read", { id: "art_000001", to: "/work/plan.md" }),
        ]),
        fauxAssistantMessage([fauxText("Copied.")]),
      ],
      { sources: { sandbox, attachments } },
    );

    expect(store.versions.get("art_000001")).toEqual([PLAN]);
    expect(calls.map((c) => c.output)).toEqual([
      'Saved art_000001 v1 "Trip plan" (notes.md, 28 B, 5 lines) from attachment:up1. The owner sees it; don\'t repeat its content.',
      "Copied art_000001 v1 (notes.md, 28 B, 5 lines) to /work/plan.md.",
    ]);
    expect(disk.get("/work/plan.md")?.toString("utf8")).toBe(PLAN);
  }, 15_000);

  it("saves a binary file as an image the model can copy back but not read or edit", async () => {
    const store = memoryStore();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0xff]);
    const { sandbox, disk } = fakeSandbox({ "/work/chart.png": png });
    const { calls } = await chat(
      store,
      [
        fauxAssistantMessage([
          fauxToolCall("artifact_write", { title: "Chart", from: "/work/chart.png" }),
        ]),
        fauxAssistantMessage([fauxToolCall("artifact_read", { id: "art_000001" })]),
        fauxAssistantMessage([
          fauxToolCall("artifact_edit", {
            id: "art_000001",
            edits: [{ old_text: "PNG", new_text: "GIF" }],
          }),
        ]),
        fauxAssistantMessage([
          fauxToolCall("artifact_read", { id: "art_000001", to: "/work/copy.png" }),
        ]),
        fauxAssistantMessage([fauxText("Done.")]),
      ],
      { sources: { sandbox } },
    );

    expect(calls.map((c) => [c.status, c.output])).toEqual([
      [
        "done",
        'Saved art_000001 v1 "Chart" (chart.png, 11 B) from /work/chart.png. The owner sees it; don\'t repeat its content.',
      ],
      [
        "done",
        'art_000001 v1 "Chart" (chart.png, 11 B) is an image; the owner sees it. Pass to with a sandbox path to work on it there.',
      ],
      [
        "error",
        "art_000001 is an image; edits apply to text. Replace it with artifact_write({id, from}).",
      ],
      ["done", "Copied art_000001 v1 (chart.png, 11 B) to /work/copy.png."],
    ]);
    expect(calls[0]!.artifact).toMatchObject({ kind: "image", seq: 1 });
    expect(disk.get("/work/copy.png")).toEqual(png);
  }, 15_000);

  it("refuses a binary name given as content, and a missing file, saying what to do", async () => {
    const store = memoryStore();
    const { sandbox } = fakeSandbox({});
    const { calls } = await chat(
      store,
      [
        fauxAssistantMessage([
          fauxToolCall("artifact_write", { title: "Deck", name: "deck.pdf", content: "%PDF" }),
        ]),
        fauxAssistantMessage([
          fauxToolCall("artifact_write", { title: "Gone", from: "/work/gone.md" }),
        ]),
        fauxAssistantMessage([fauxText("Stopped.")]),
      ],
      { sources: { sandbox } },
    );

    expect(calls.map((c) => [c.status, c.output])).toEqual([
      [
        "error",
        "deck.pdf is a binary file: pass it with from (a sandbox path or attachment), not content.",
      ],
      ["error", "Could not read /work/gone.md in the sandbox: No such file: /work/gone.md"],
    ]);
    expect(store.versions.size).toBe(0);
  }, 15_000);
});

describe("applyEdits", () => {
  it("applies edits in order and replaces every match only with replace_all", () => {
    expect(
      applyEdits(PLAN, [
        { old_text: "- pack", new_text: "- bag", replace_all: true },
        { old_text: "- fly", new_text: "- $& sail" },
      ]),
    ).toEqual({
      content: "# Plan\n\n- bag\n- $& sail\n- bag\n",
      applied: [1, 2],
      lines: [3, 4],
      failures: [],
    });
  });

  it("names where a non-unique match is, and changes nothing for that edit", () => {
    expect(applyEdits(PLAN, [{ old_text: "- pack", new_text: "- bag" }])).toEqual({
      content: PLAN,
      applied: [],
      lines: [],
      failures: [
        {
          index: 1,
          message:
            "old_text matches 2 places (lines 3, 5). Add surrounding lines so it matches once, or set replace_all.",
        },
      ],
    });
  });

  it("matches whole lines that differ only in trailing spaces or line endings", () => {
    const page = "<ul>\r\n  <li>one</li>   \r\n</ul>\r\n";
    expect(
      applyEdits(page, [{ old_text: "<ul>\n  <li>one</li>", new_text: "<ol>\n  <li>1</li>" }]),
    ).toEqual({
      content: "<ol>\n  <li>1</li>\n</ul>\r\n",
      applied: [1],
      lines: [1],
      failures: [],
    });
  });
});
