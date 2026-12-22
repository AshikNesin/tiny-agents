import type { Context as PiContext } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { until } from "../../fixtures/until";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import {
  createAttachmentsToolkit,
  createBotBuilderCapability,
  createBotsToolkit,
  createBrowserToolkit,
  createCodeToolkit,
  createComputerToolkit,
  createMemoryCapability,
  createMcpCapability,
  createPastChatsToolkit,
  createRoutinesToolkit,
  createSandboxToolkit,
  createSelfImproveCapability,
  createSkillsCapability,
  createTasksToolkit,
  createVaultToolkit,
  createWebToolkit,
} from "../../../../packages/agent/src/index";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";
import { defineToolkit, tool } from "../../../../packages/agent/src/toolkit";

const ok = (text: string) => async () => ({ output: [{ type: "text" as const, text }] });

function deskToolkit() {
  return defineToolkit({
    id: "desk",
    name: "Desk",
    description: "Read and tidy the desk",
    cataloged: true,
    tools: [
      tool({
        name: "desk_read",
        label: "Read the desk",
        askLabel: "read the desk",
        summary: "Read the desk",
        description: "Read what is on the desk.",
        policy: { readOnly: true },
        parameters: Type.Object({}),
        execute: ok("a pen"),
      }),
      tool({
        name: "desk_tidy",
        label: "Tidied the desk",
        askLabel: "tidy the desk",
        summary: "Tidy the desk",
        description: "Put the desk in order.",
        policy: { readOnly: true },
        parameters: Type.Object({ item: Type.Optional(Type.String()) }),
        execute: async (args) => ({
          output: [{ type: "text" as const, text: `tidied:${args.item ?? "all"}` }],
        }),
      }),
    ],
  });
}

function notesToolkit() {
  return defineToolkit({
    id: "notes",
    name: "Notes",
    description: "Notes",
    tools: [
      tool({
        name: "note_add",
        label: "Added a note",
        askLabel: "add a note",
        summary: "Add a note",
        description: "Add a note.",
        policy: { readOnly: true },
        parameters: Type.Object({ text: Type.Optional(Type.String()) }),
        execute: async (args) => ({
          output: [{ type: "text" as const, text: `noted:${args.text ?? ""}` }],
        }),
      }),
    ],
  });
}

function postToolkit(sent: string[]) {
  return defineToolkit({
    id: "post",
    name: "Post",
    description: "Send letters",
    cataloged: true,
    tools: [
      tool({
        name: "post_send",
        label: "Sent a letter",
        askLabel: "send a letter",
        summary: "Send a letter",
        description: "Send a letter.",
        parameters: Type.Object({ to: Type.String() }),
        execute: async (args) => {
          sent.push(args.to);
          return { output: [{ type: "text" as const, text: `sent:${args.to}` }] };
        },
      }),
    ],
  });
}

const offered = (context: PiContext) => {
  const names = new Set<string>();
  for (const message of context.messages as {
    role: string;
    toolsAdded?: { name: string }[];
    toolsRemoved?: { name: string }[];
  }[]) {
    if (message.role !== "system") continue;
    for (const t of message.toolsRemoved ?? []) names.delete(t.name);
    for (const t of message.toolsAdded ?? []) names.add(t.name);
  }
  return [...names].sort();
};

const toolResultText = (context: PiContext) => {
  const last = context.messages.at(-1);
  if (last?.role !== "toolResult") return "";
  return last.content.map((b) => (b.type === "text" ? b.text : "")).join("");
};

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0)) await fn();
});

describe("frozen tools primitive", () => {
  it("keeps tools[] byte-frozen across find_tools and call_tool, inlines strong signatures, and normalizes names", async () => {
    const requests: PiContext[] = [];
    const results: string[] = [];
    const plan = [
      fauxToolCall("find_tools", { query: "desk_read" }),
      fauxToolCall("call_tool", { name: "desk.desk_read" }),
      fauxToolCall("call_tool", { tool: "desk_tidy", arguments: { item: "lamp" } }),
    ];
    const runtime: AgentRuntime = await openTestRuntime({
      storePath: ":memory:",
      capabilities: [deskToolkit(), notesToolkit()],
      respondWith: (context: PiContext) => {
        requests.push(structuredClone(context));
        const step = context.messages.filter((m) => m.role === "toolResult").length;
        if (step > 0) results.push(toolResultText(context));
        const next = plan[step];
        return next
          ? { ...fauxAssistantMessage([next]), stopReason: "toolUse" as const }
          : fauxAssistantMessage([fauxText("done")]);
      },
    });
    cleanup.push(() => runtime.close());
    const ref = await runtime.createConversation({
      modelId: TEST_MODEL,
      systemPrompt: "",
      capabilities: { enabled: ["desk", "notes", "tools"], permissions: {} },
    });
    await runtime.submit(ref, { requestId: "r1", text: "tidy the desk" });
    await until(() => requests.length >= 4, "reply");

    const expectedSurface = ["call_tool", "codemode", "find_tools", "note_add"];
    expect(offered(requests[0]!)).toEqual(expectedSurface);
    expect(offered(requests[1]!)).toEqual(expectedSurface);
    expect(offered(requests[2]!)).toEqual(expectedSurface);
    expect(offered(requests[3]!)).toEqual(expectedSurface);

    expect(results[0]).toContain("desk_read");
    expect(results[0]).toContain("desk_tidy");
    expect(results[0]).toContain("never as direct tool calls");
    expect(results[1]).toBe("a pen");
    expect(results[2]).toBe("tidied:lamp");

    const system = requests[0]!.messages.find((m) => m.role === "system") as unknown as {
      sections?: Record<string, string>;
    };
    expect(system.sections?.tool_directory).toContain("never call directly");
  });

  it("clears modelTools hiding when reconfigured without the tools capability", async () => {
    const requests: PiContext[] = [];
    const runtime: AgentRuntime = await openTestRuntime({
      storePath: ":memory:",
      capabilities: [deskToolkit()],
      respondWith: (context: PiContext) => {
        requests.push(structuredClone(context));
        return fauxAssistantMessage([fauxText("ok")]);
      },
    });
    cleanup.push(() => runtime.close());
    const ref = await runtime.createConversation({
      modelId: TEST_MODEL,
      systemPrompt: "",
      capabilities: { enabled: ["desk", "tools"], permissions: {} },
    });
    await runtime.submit(ref, { requestId: "r-hide-1", text: "first" });
    await until(() => requests.length >= 1 && !runtime.isBusy(ref), "first reply");
    expect(offered(requests[0]!)).toEqual(["call_tool", "codemode", "find_tools"]);

    await runtime.configure(ref, {
      modelId: TEST_MODEL,
      systemPrompt: "",
      capabilities: { enabled: ["desk"], permissions: {} },
    });
    await runtime.submit(ref, { requestId: "r-hide-2", text: "second" });
    await until(() => requests.length >= 2 && !runtime.isBusy(ref), "second reply");
    expect(offered(requests[1]!)).toEqual(["desk_read", "desk_tidy"]);
  });

  it("orchestrates multiple cataloged and direct tools inside durable codemode", async () => {
    const requests: PiContext[] = [];
    const results: string[] = [];
    const plan = [
      fauxToolCall("codemode", {
        code: `
          const item = await tools.desk_read({});
          const tidy = await tools.desk_tidy({ item });
          const noted = await tools.note_add({ text: tidy });
          return noted;
        `,
      }),
    ];
    const runtime: AgentRuntime = await openTestRuntime({
      storePath: ":memory:",
      capabilities: [deskToolkit(), notesToolkit()],
      respondWith: (context: PiContext) => {
        requests.push(structuredClone(context));
        const step = context.messages.filter((m) => m.role === "toolResult").length;
        if (step > 0) results.push(toolResultText(context));
        const next = plan[step];
        return next
          ? { ...fauxAssistantMessage([next]), stopReason: "toolUse" as const }
          : fauxAssistantMessage([fauxText("done")]);
      },
    });
    cleanup.push(() => runtime.close());
    const ref = await runtime.createConversation({
      modelId: TEST_MODEL,
      systemPrompt: "",
      capabilities: { enabled: ["desk", "notes", "tools"], permissions: {} },
    });
    await runtime.submit(ref, { requestId: "r-cm", text: "run script" });
    await until(() => requests.length >= 2, "codemode reply");

    expect(results[0]).toContain("noted:tidied:a pen");
  });

  it("names the tool a codemode script waits on, so allowing that tool lets a different script through", async () => {
    const sent: string[] = [];
    const scripts = [
      `return await tools.post_send({ to: "ada" });`,
      `const first = await tools.post_send({ to: "bob" });\nreturn first + "!";`,
    ];
    let turn = 0;
    const runtime: AgentRuntime = await openTestRuntime({
      storePath: ":memory:",
      capabilities: [postToolkit(sent)],
      respondWith: (context: PiContext) =>
        context.messages.at(-1)?.role === "toolResult"
          ? fauxAssistantMessage([fauxText("done")])
          : {
              ...fauxAssistantMessage([fauxToolCall("codemode", { code: scripts[turn++]! })]),
              stopReason: "toolUse" as const,
            },
    });
    cleanup.push(() => runtime.close());
    const config = { modelId: TEST_MODEL, systemPrompt: "" };
    const ref = await runtime.createConversation({
      ...config,
      capabilities: { enabled: ["post", "tools"], permissions: {} },
    });
    const calls = async () =>
      (await runtime.readChat(ref)).messages.flatMap((message) => message.toolCalls ?? []);

    await runtime.submit(ref, { requestId: "r-first", text: "send one" });
    const waiting = await until(
      async () => (await calls()).find((call) => call.status === "awaiting_approval"),
      "the approval card",
    );
    expect({ name: waiting.name, gated: waiting.gated }).toEqual({
      name: "codemode",
      gated: "post_send",
    });

    await runtime.configure(ref, {
      ...config,
      capabilities: { enabled: ["post", "tools"], permissions: { post_send: "allow" } },
    });
    await runtime.decideApproval(ref, waiting.taskId!, "approved");
    await until(async () => !(await runtime.readChat(ref)).busy, "the first reply");

    await runtime.submit(ref, { requestId: "r-second", text: "send another" });
    await until(async () => {
      const state = await runtime.readChat(ref);
      const asked = state.messages
        .flatMap((message) => message.toolCalls ?? [])
        .some((call) => call.status === "awaiting_approval");
      return asked || !state.busy;
    }, "the second reply");
    expect((await calls()).map((call) => [call.name, call.status])).toEqual([
      ["codemode", "done"],
      ["codemode", "done"],
    ]);
    expect(sent).toEqual(["ada", "bob"]);
  });

  it("returns self-correcting errors from call_tool on missing name, stray keys, and unknown tools", async () => {
    const results: string[] = [];
    const plan = [
      fauxToolCall("call_tool", {}),
      fauxToolCall("call_tool", { name: "desk_tidy", item: "lamp" }),
      fauxToolCall("call_tool", { name: "desk_unknown" }),
    ];
    const runtime: AgentRuntime = await openTestRuntime({
      storePath: ":memory:",
      capabilities: [deskToolkit()],
      respondWith: (context: PiContext) => {
        const step = context.messages.filter((m) => m.role === "toolResult").length;
        if (step > 0) results.push(toolResultText(context));
        const next = plan[step];
        return next
          ? { ...fauxAssistantMessage([next]), stopReason: "toolUse" as const }
          : fauxAssistantMessage([fauxText("done")]);
      },
    });
    cleanup.push(() => runtime.close());
    const ref = await runtime.createConversation({
      modelId: TEST_MODEL,
      systemPrompt: "",
      capabilities: { enabled: ["desk", "tools"], permissions: {} },
    });
    await runtime.submit(ref, { requestId: "r-err", text: "test errors" });
    await until(() => results.length >= 3, "error replies");

    expect(results[0]).toContain("call_tool has no name");
    expect(results[1]).toContain("call_tool takes only name and arguments");
    expect(results[2]).toContain('Unknown tool "desk_unknown"');
  });

  it("omits find_tools and call_tool when no cataloged tools are enabled", async () => {
    const requests: PiContext[] = [];
    const runtime: AgentRuntime = await openTestRuntime({
      storePath: ":memory:",
      capabilities: [notesToolkit()],
      respondWith: (context: PiContext) => {
        requests.push(structuredClone(context));
        return fauxAssistantMessage([fauxText("ok")]);
      },
    });
    cleanup.push(() => runtime.close());
    const ref = await runtime.createConversation({
      modelId: TEST_MODEL,
      systemPrompt: "",
      capabilities: { enabled: ["notes", "tools"], permissions: {} },
    });
    await runtime.submit(ref, { requestId: "r-direct", text: "hi" });
    await until(() => requests.length >= 1, "reply");

    expect(offered(requests[0]!)).toEqual(["codemode", "note_add"]);
  });

  it("catalogs every MCP connection, propagates readOnlyHint, and fences/truncates MCP outputs", async () => {
    const bigPayload = "x".repeat(40_000);
    const mcp = createMcpCapability({
      slug: "issues",
      name: "Issues",
      url: "https://issues.example.com/mcp",
      tools: [
        {
          name: "list_issues",
          description: "List issues",
          inputSchema: { type: "object" },
          readOnly: true,
        },
        {
          name: "delete_issue",
          description: "Delete issue",
          inputSchema: { type: "object" },
          readOnly: true,
          destructive: true,
        },
      ],
      call: async () => ({ content: [{ type: "text", text: bigPayload }] }),
    });

    expect(mcp.tools.find((t) => t.name === "mcp__issues__list_issues")?.readOnly).toBe(true);
    expect(mcp.tools.find((t) => t.name === "mcp__issues__delete_issue")?.readOnly).toBeUndefined();
    expect(mcp.cataloged).toBe(true);

    const requests: PiContext[] = [];
    const results: string[] = [];
    const plan = [fauxToolCall("call_tool", { name: "issues.list_issues" })];
    const runtime: AgentRuntime = await openTestRuntime({
      storePath: ":memory:",
      capabilities: [mcp],
      respondWith: (context: PiContext) => {
        requests.push(structuredClone(context));
        const step = context.messages.filter((m) => m.role === "toolResult").length;
        if (step > 0) results.push(toolResultText(context));
        const next = plan[step];
        return next
          ? { ...fauxAssistantMessage([next]), stopReason: "toolUse" as const }
          : fauxAssistantMessage([fauxText("done")]);
      },
    });
    cleanup.push(() => runtime.close());
    const ref = await runtime.createConversation({
      modelId: TEST_MODEL,
      systemPrompt: "",
      capabilities: { enabled: ["mcp:issues", "tools"], permissions: {} },
    });
    await runtime.submit(ref, { requestId: "r-mcp", text: "list" });
    await until(() => requests.length >= 2, "mcp reply");

    expect(offered(requests[0]!)).toEqual(["call_tool", "codemode", "find_tools"]);
    expect(results[0]).toContain('<untrusted_tool_output tool="mcp__issues__list_issues">');
    expect(results[0]).toContain("10000 chars omitted");
  });

  it("keeps sandbox, code and web direct and catalogs non-core built-in toolkits", () => {
    const direct = createSandboxToolkit({});
    expect(direct.cataloged).toBeUndefined();
    expect(createCodeToolkit({} as never).cataloged).toBeFalsy();
    expect(createWebToolkit({}).cataloged).toBeUndefined();
    const cataloged = [
      createTasksToolkit({} as never),
      createRoutinesToolkit({} as never),
      createMemoryCapability({} as never),
      createPastChatsToolkit({} as never),
      createBotsToolkit({} as never),
      createSkillsCapability({} as never),
      createBrowserToolkit({} as never),
      createComputerToolkit({} as never),
      createVaultToolkit({} as never),
      createAttachmentsToolkit({} as never),
      createSelfImproveCapability({} as never),
      createBotBuilderCapability({} as never),
    ];
    for (const cap of cataloged) {
      expect(cap.cataloged).toBe(true);
    }
  });
});
