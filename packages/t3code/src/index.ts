import { z } from "zod";
import { createMcpClient, NOT_SET_UP, T3NotSetUp, T3Refused, type McpOptions } from "./mcp";

export { mcpEndpoint, T3NotSetUp, T3Offline, T3Refused, T3SignInNeeded } from "./mcp";

const WAIT_MS = 5_000;

export const ORCHESTRATOR_OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["requestId", "status", "summary", "threads", "pullRequests"],
  properties: {
    requestId: { type: "string", description: "The id from the [tiny-agents request ...] marker." },
    status: { type: "string", enum: ["done", "failed", "needs_user"] },
    summary: { type: "string", description: "What was done, or why it failed." },
    threads: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["link", "threadId"],
        properties: { link: { type: "string" }, threadId: { type: "string" } },
      },
    },
    pullRequests: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["url", "merged"],
        properties: {
          url: { type: "string" },
          merged: {
            type: "boolean",
            description: "true when you merged it or set it to auto-merge.",
          },
        },
      },
    },
    checks: {
      type: "array",
      description: "The commands you ran to check the work, and whether each passed.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["command", "passed"],
        properties: { command: { type: "string" }, passed: { type: "boolean" } },
      },
    },
    question: { type: "string", description: "What the owner must answer, when needs_user." },
  },
} as const;

const Output = z.object({
  requestId: z.string().min(1),
  status: z.enum(["done", "failed", "needs_user"]),
  summary: z.string(),
  threads: z.array(z.object({ link: z.string(), threadId: z.string() })),
  pullRequests: z.array(z.object({ url: z.string(), merged: z.boolean() })),
  checks: z.array(z.object({ command: z.string(), passed: z.boolean() })).optional(),
  question: z.string().optional(),
});
export type OrchestratorOutput = z.infer<typeof Output>;

export type RunReading =
  | { state: "waiting" }
  | { state: "output"; output: OrchestratorOutput }
  | { state: "lost"; note: string };

export interface CodeRequest {
  requestId: string;
  brief: string;
  repo?: string;
  requester?: string;
}

const Sent = z.object({ runId: z.string().min(1) });
const Started = Sent.extend({ link: z.string().optional() });

const Waited = z.object({
  status: z.string(),
  timedOut: z.boolean(),
  output: z.unknown().optional(),
});

const ThreadRead = z.object({ thread: z.object({ status: z.string() }) });

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const marker = (kind: "request" | "reply" | "cancel", requestId: string) =>
  `[tiny-agents ${kind} ${requestId}]`;

const returnNote = (requestId: string) =>
  `Return the result through this message's structured output (t3_submit_output), with requestId "${requestId}". You may submit it in a later turn, after your delegates finish. Use status "needs_user" with a question when only the owner can decide, "failed" when the work cannot be done, list every thread and pull request you used, and the checks you ran. tiny-agents reads each pull request's state and CI from GitHub.`;

export function requestMessage(request: CodeRequest): string {
  const id = request.requestId;
  return [
    marker("request", id),
    "tiny-agents hands you this coding request. Orchestrate it as you normally do: you choose the project, branch, PR and merge, and pick or launch the threads that do the work. tiny-agents opens no pull request and touches no repository.",
    "",
    ...(request.requester ? [`Asked by: ${request.requester} (a tiny-agents bot)`] : []),
    ...(request.repo ? [`Repository: ${request.repo}`] : []),
    returnNote(id),
    "",
    "Request:",
    request.brief,
  ].join("\n");
}

export function replyMessage(requestId: string, message: string): string {
  return [
    marker("reply", requestId),
    `The owner answers about the tiny-agents request ${requestId}.`,
    returnNote(requestId),
    "",
    message,
  ].join("\n");
}

export function cancelMessage(requestId: string): string {
  return [
    marker("cancel", requestId),
    `The owner stopped the tiny-agents request ${requestId}. Stop the work you started for it and do not open or merge anything more for it. No structured output is needed.`,
  ].join("\n");
}

export interface T3CodeOptions extends McpOptions {
  orchestratorThread: () => string | undefined;
}

export interface T3Code {
  check(): Promise<void>;
  start(request: CodeRequest): Promise<{ threadId: string; runId: string; link?: string }>;
  reply(
    threadId: string,
    requestId: string,
    message: string,
    key: string,
  ): Promise<{ runId: string }>;
  cancel(threadId: string, requestId: string, key: string): Promise<{ runId: string }>;
  read(threadId: string, runId: string): Promise<RunReading>;
  ended(threadId: string, runId: string): Promise<boolean>;
}

export function createT3Code(options: T3CodeOptions): T3Code {
  const mcp = createMcpClient(options);

  function orchestrator(): string {
    if (!options.url()?.trim() || !options.token()?.trim()) throw new T3NotSetUp(NOT_SET_UP);
    const thread = options.orchestratorThread()?.trim();
    if (!thread) {
      throw new T3NotSetUp(
        "T3 Code has no orchestrator thread to hand work to. Add its thread id in Settings → Use from other apps.",
      );
    }
    return thread;
  }

  function send<T>(
    threadId: string,
    message: string,
    key: string,
    mode: "queue" | "steer",
    wantsOutput: boolean,
    answer: z.ZodType<T>,
  ) {
    return mcp.call(
      "t3_thread_send",
      {
        threadId,
        message,
        mode,
        clientRequestId: key,
        ...(wantsOutput ? { outputSchema: ORCHESTRATOR_OUTPUT_SCHEMA } : {}),
      },
      answer,
    );
  }

  return {
    async check() {
      await mcp.call("t3_thread_read", { threadId: orchestrator(), limit: 1 }, ThreadRead);
    },

    async start(request) {
      const threadId = orchestrator();
      const message = requestMessage(request);
      const started = await send(threadId, message, request.requestId, "queue", true, Started);
      return { threadId, ...started };
    },

    async reply(threadId, requestId, message, key) {
      return send(threadId, replyMessage(requestId, message), key, "queue", true, Sent);
    },

    async cancel(threadId, requestId, key) {
      try {
        return await send(threadId, cancelMessage(requestId), key, "steer", false, Sent);
      } catch (error) {
        if (!(error instanceof T3Refused)) throw error;
        return send(threadId, cancelMessage(requestId), `${key}-queued`, "queue", false, Sent);
      }
    },

    async ended(threadId, runId) {
      const wait = await mcp.call(
        "t3_thread_wait",
        { threadId, runId, timeoutMs: WAIT_MS },
        Waited,
      );
      return !wait.timedOut;
    },

    async read(threadId, runId) {
      const wait = await mcp.call(
        "t3_thread_wait",
        { threadId, runId, untilOutput: true, timeoutMs: WAIT_MS },
        Waited,
      );
      if (wait.output !== undefined) {
        const output = Output.safeParse(
          typeof wait.output === "string" ? parseJson(wait.output) : wait.output,
        );
        return output.success
          ? { state: "output", output: output.data }
          : {
              state: "lost",
              note: "T3 Code returned a result that does not fit the tiny-agents schema.",
            };
      }
      return { state: "waiting" };
    },
  };
}
