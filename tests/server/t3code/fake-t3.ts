export const ORCHESTRATOR = "fba9f578-7e92-41b8-89f6-f94863c4230e";

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: { id?: number; method: string; params?: { name: string; arguments: unknown } };
}

interface Send {
  threadId: string;
  message: string;
  mode: string;
  clientRequestId: string;
  outputSchema?: unknown;
}

function ok(structuredContent: unknown): Record<string, unknown> {
  return {
    content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    structuredContent,
    isError: false,
  };
}

function refused(code: string, message: string): Record<string, unknown> {
  return {
    _meta: { "website.effect/toolError": { kind: "failure", tag: "OrchestratorMcpFailure" } },
    content: [
      { type: "text", text: JSON.stringify({ _tag: "OrchestratorMcpFailure", code, message }) },
    ],
    isError: true,
  };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

export const runOf = (ordinal: number) => `run:thread:${ORCHESTRATOR}:ordinal:${ordinal}`;

export function fakeT3() {
  const sent: Sent[] = [];
  const queued: Send[] = [];
  const runs = new Map<string, string>();
  const outputs = new Map<string, unknown>();
  const ended = new Map<string, string>();
  const hung = new Map<string, Array<() => void>>();
  const state = { status: 200, unreachable: false, bearer: "bearer-for-tests" };
  const busy = (runId: string) => !outputs.has(runId) && !ended.has(runId);

  function tool(name: string, args: Record<string, unknown>): Record<string, unknown> {
    if (args.threadId !== ORCHESTRATOR) {
      return refused("thread_not_found", `No thread ${String(args.threadId)}.`);
    }
    if (name === "t3_thread_read") return ok({ thread: { status: "idle" } });
    if (name === "t3_thread_send") {
      const send = args as unknown as Send;
      if (send.mode === "steer") {
        const turn = [...runs.values()].findLast(busy);
        if (!turn) {
          return refused(
            "thread_not_sendable",
            `Thread ${ORCHESTRATOR} has no running turn that can be steered. Send with mode: "auto" or "queue" to start a new turn there.`,
          );
        }
        queued.push(send);
        return ok({ threadId: ORCHESTRATOR, runId: turn, status: "running", delivery: "steered" });
      }
      const known = runs.get(send.clientRequestId);
      const runId = known ?? runOf(runs.size + 1);
      if (!known) {
        runs.set(send.clientRequestId, runId);
        queued.push(send);
      }
      return ok({
        threadId: ORCHESTRATOR,
        link: `https://app.t3.codes/threads/9ed47e88/${ORCHESTRATOR}`,
        messageId: `message:mcp:client:thread-send:${runs.size}`,
        runId,
        status: "queued",
        delivery: "queued",
      });
    }
    if (name === "t3_thread_wait") {
      const runId = String(args.runId);
      const base = { threadId: ORCHESTRATOR, runId };
      if (outputs.has(runId)) {
        return ok({ ...base, status: "completed", timedOut: false, output: outputs.get(runId) });
      }
      if (ended.has(runId)) {
        return ok({ ...base, status: ended.get(runId), timedOut: args.untilOutput === true });
      }
      return ok({ ...base, status: "running", timedOut: true });
    }
    return refused("unknown_tool", `No tool ${name}.`);
  }

  function hang(signal: AbortSignal | null | undefined, release: Array<() => void>) {
    return new Promise<never>((_, reject) => {
      const abort = () => reject(new DOMException("The operation timed out.", "TimeoutError"));
      if (signal?.aborted) abort();
      signal?.addEventListener("abort", abort);
      release.push(() => reject(new TypeError("fetch failed")));
    });
  }

  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (state.unreachable) throw new TypeError("fetch failed");
    const body = JSON.parse(String(init?.body)) as Sent["body"];
    const waitsOn = (body.params?.arguments as { runId?: string } | undefined)?.runId;
    const release = waitsOn === undefined ? undefined : hung.get(waitsOn);
    if (body.params?.name === "t3_thread_wait" && release) return hang(init?.signal, release);
    const headers = init?.headers as Record<string, string>;
    sent.push({ url: String(input), headers, body });
    if (headers.authorization !== `Bearer ${state.bearer}`) {
      return json({ jsonrpc: "2.0", id: body.id, error: { code: -32001, message: "no" } }, 401);
    }
    if (state.status !== 200) {
      return json(
        { jsonrpc: "2.0", id: body.id, error: { code: -32000, message: "Down for repair" } },
        state.status,
      );
    }
    if (body.method === "initialize") {
      return json(
        {
          jsonrpc: "2.0",
          id: body.id,
          result: {
            protocolVersion: "2025-06-18",
            capabilities: { logging: {}, tools: { listChanged: true }, completions: {} },
            serverInfo: { name: "T3 Code", version: "0.1.16" },
          },
        },
        200,
        { "mcp-session-id": "e360b83b-5a80", "mcp-protocol-version": "2025-06-18" },
      );
    }
    if (body.method === "notifications/initialized") return new Response("", { status: 202 });
    const result = tool(body.params!.name, body.params!.arguments as Record<string, unknown>);
    return json({ jsonrpc: "2.0", id: body.id, result });
  }) as typeof globalThis.fetch;

  return {
    fetch,
    sent,
    queued,
    state,
    calls: () =>
      sent.filter((one) => one.body.method === "tools/call").map((one) => one.body.params!),
    finish(runId: string, output: unknown) {
      outputs.set(runId, output);
    },
    end(runId: string, status: string) {
      ended.set(runId, status);
    },
    hang(runId: string) {
      hung.set(runId, []);
    },
    release(runId: string) {
      for (const fail of hung.get(runId) ?? []) fail();
      hung.delete(runId);
    },
  };
}

export type FakeT3 = ReturnType<typeof fakeT3>;
