import { z } from "zod";

const PROTOCOL = "2025-06-18";
const MCP_REQUEST_TIMEOUT_MS = 30_000;
const SESSION_HEADER = "mcp-session-id";
const NEW_TOKEN =
  "Sign in again from Settings → Use from other apps. If T3 Code asks for a pairing code, run `t3 auth pairing create` on the T3 Code machine.";

const RpcReply = z.object({
  id: z.union([z.number(), z.string(), z.null()]).optional(),
  result: z.unknown().optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional(),
});
type Reply = z.infer<typeof RpcReply>;

const ToolReply = z.object({
  isError: z.boolean().optional(),
  structuredContent: z.unknown().optional(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
});

const ToolFailure = z.object({ message: z.string() });

export const NOT_SET_UP =
  "T3 Code is not set up: it needs its server URL and a sign-in. Add both in Settings → Use from other apps.";

export class T3Refused extends Error {}

export class T3Offline extends Error {}

export class T3SignInNeeded extends Error {}

export class T3NotSetUp extends Error {}

export interface McpOptions {
  url: () => string | undefined;
  token: () => string | undefined;
  fetch?: typeof fetch;
  requestTimeoutMs?: number;
}

export interface McpClient {
  call<S extends z.ZodType>(
    tool: string,
    args: Record<string, unknown>,
    shape: S,
  ): Promise<z.infer<S>>;
}

export function mcpEndpoint(url: string): string {
  return `${url
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/mcp$/, "")}/mcp`;
}

export function oneLine(text: string): string {
  return text.replaceAll(/\s*\n\s*/g, " ").trim();
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function replyOf(body: string, eventStream: boolean, id: number): Reply | undefined {
  const texts = eventStream
    ? body.split(/\r?\n\r?\n/).map((event) =>
        event
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n"),
      )
    : [body];
  for (const text of texts) {
    const reply = RpcReply.safeParse(parseJson(text));
    if (reply.success && reply.data.id === id) return reply.data;
  }
  return undefined;
}

function failureOf(content: readonly { text?: string }[] | undefined): string {
  const text = content?.find((part) => part.text)?.text ?? "";
  const failure = ToolFailure.safeParse(parseJson(text));
  return failure.success ? failure.data.message : text || "it gave no reason";
}

export function createMcpClient(options: McpOptions): McpClient {
  const timeoutMs = options.requestTimeoutMs ?? MCP_REQUEST_TIMEOUT_MS;
  let nextId = 0;
  let session: { key: string; id: Promise<string | undefined> } | undefined;

  async function post(
    endpoint: string,
    token: string,
    sessionId: string | undefined,
    body: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<Response> {
    const doFetch = options.fetch ?? fetch;
    try {
      return await doFetch(endpoint, {
        method: "POST",
        signal,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...(sessionId ? { [SESSION_HEADER]: sessionId, "mcp-protocol-version": PROTOCOL } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", ...body }),
      });
    } catch (error) {
      throw offline(endpoint, error, signal);
    }
  }

  function offline(endpoint: string, error: unknown, signal: AbortSignal): T3Offline {
    if (signal.aborted) {
      return new T3Offline(
        `T3 Code at ${endpoint} did not answer within ${timeoutMs / 1000}s. Check that the server is running and not overloaded.`,
        { cause: error },
      );
    }
    return new T3Offline(
      `Could not reach T3 Code at ${endpoint} (${String(error)}). Check that the server is running and the URL in Settings → Use from other apps is right.`,
      { cause: error },
    );
  }

  async function request(
    endpoint: string,
    token: string,
    sessionId: string | undefined,
    method: string,
    params: Record<string, unknown>,
  ): Promise<{ status: number; sessionId?: string; reply?: Reply }> {
    const id = ++nextId;
    const signal = AbortSignal.timeout(timeoutMs);
    const response = await post(endpoint, token, sessionId, { id, method, params }, signal);
    let body: string;
    try {
      body = await response.text();
    } catch (error) {
      throw offline(endpoint, error, signal);
    }
    const eventStream = (response.headers.get("content-type") ?? "").includes("text/event-stream");
    return {
      status: response.status,
      sessionId: response.headers.get(SESSION_HEADER) ?? undefined,
      reply: replyOf(body, eventStream, id),
    };
  }

  function refuse(status: number, endpoint: string, reply: Reply | undefined): never {
    if (status === 401) {
      throw new T3SignInNeeded(
        `T3 Code refused the token (HTTP 401): it is wrong, expired or revoked. ${NEW_TOKEN}`,
      );
    }
    const detail = reply?.error ? `: ${oneLine(reply.error.message)}` : "";
    throw new T3Offline(
      `T3 Code at ${endpoint} answered HTTP ${status}${detail}. Check the URL in Settings → Use from other apps and that the server is up to date.`,
    );
  }

  async function open(endpoint: string, token: string): Promise<string | undefined> {
    const opened = await request(endpoint, token, undefined, "initialize", {
      protocolVersion: PROTOCOL,
      capabilities: {},
      clientInfo: { name: "tiny-agents", version: "0.1.0" },
    });
    if (opened.status !== 200 || !opened.reply?.result)
      refuse(opened.status, endpoint, opened.reply);
    await post(
      endpoint,
      token,
      opened.sessionId,
      { method: "notifications/initialized" },
      AbortSignal.timeout(timeoutMs),
    );
    return opened.sessionId;
  }

  async function sessionFor(endpoint: string, token: string): Promise<string | undefined> {
    const key = `${endpoint}\n${token}`;
    if (session?.key !== key) session = { key, id: open(endpoint, token) };
    const current = session;
    try {
      return await current.id;
    } catch (error) {
      if (session === current) session = undefined;
      throw error;
    }
  }

  return {
    async call(tool, args, shape) {
      const url = options.url()?.trim();
      const token = options.token()?.trim();
      if (!url || !token) {
        throw new T3NotSetUp(NOT_SET_UP);
      }
      const endpoint = mcpEndpoint(url);
      const params = { name: tool, arguments: args };
      let answer = await request(
        endpoint,
        token,
        await sessionFor(endpoint, token),
        "tools/call",
        params,
      );
      if (answer.status === 404) {
        session = undefined;
        answer = await request(
          endpoint,
          token,
          await sessionFor(endpoint, token),
          "tools/call",
          params,
        );
      }
      if (answer.status !== 200) refuse(answer.status, endpoint, answer.reply);
      if (answer.reply?.error) {
        throw new T3Refused(
          `T3 Code refused ${tool}: ${oneLine(answer.reply.error.message)}. If the tool is missing, sign in again with Full access or update T3 Code.`,
        );
      }
      const unexpected = new Error(
        `T3 Code sent an unexpected ${tool} result. Update T3 Code or @tiny-agents/t3code so they match.`,
      );
      const result = ToolReply.safeParse(answer.reply?.result);
      if (!result.success) throw unexpected;
      if (result.data.isError) {
        throw new T3Refused(
          `T3 Code could not run ${tool}: ${oneLine(failureOf(result.data.content))} Fix that in T3 Code, then try again.`,
        );
      }
      const parsed = shape.safeParse(result.data.structuredContent);
      if (!parsed.success) throw unexpected;
      return parsed.data;
    },
  };
}
