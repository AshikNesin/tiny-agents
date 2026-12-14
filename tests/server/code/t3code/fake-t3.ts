interface Sent {
  url: string;
  headers: Record<string, string>;
  body: { id?: number; method: string; params?: { name: string; arguments: unknown } };
}

export type Reply = Record<string, unknown> | ((args: unknown) => Record<string, unknown>);

export function ok(structuredContent: unknown): Record<string, unknown> {
  return {
    content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    structuredContent,
    isError: false,
  };
}

export function refused(code: string, message: string): Record<string, unknown> {
  return {
    _meta: { "website.effect/toolError": { kind: "failure", tag: "OrchestratorMcpFailure" } },
    content: [
      { type: "text", text: JSON.stringify({ _tag: "OrchestratorMcpFailure", code, message }) },
    ],
    isError: true,
  };
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

export function fakeServer(tools: Record<string, Reply>, session = "e360b83b-5a80") {
  const sent: Sent[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Sent["body"];
    sent.push({ url: String(input), headers: init?.headers as Record<string, string>, body });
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
        { "mcp-session-id": session, "mcp-protocol-version": "2025-06-18" },
      );
    }
    if (body.method === "notifications/initialized") return new Response("", { status: 202 });
    const reply = tools[body.params!.name]!;
    const result = typeof reply === "function" ? reply(body.params!.arguments) : reply;
    return json({ jsonrpc: "2.0", id: body.id, result });
  }) as typeof globalThis.fetch;
  const calls = () =>
    sent.filter((one) => one.body.method === "tools/call").map((one) => one.body.params);
  return { fetch, sent, calls };
}
