import { z } from "zod";
import type { WorkerResult, WorkerStart, WorkerStatus } from "@tiny-agents/code/contracts";
import { T3Refused, type McpClient } from "./mcp";

const REF_PREFIX = "t3-orchestrator:";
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
        required: ["url", "state"],
        properties: {
          url: { type: "string" },
          state: { type: "string", enum: ["open", "draft", "merged", "closed"] },
        },
      },
    },
    question: { type: "string", description: "What the owner must answer, when needs_user." },
  },
} as const;

const OrchestratorOutput = z.object({
  requestId: z.string().min(1),
  status: z.enum(["done", "failed", "needs_user"]),
  summary: z.string(),
  threads: z.array(z.object({ link: z.string(), threadId: z.string() })),
  pullRequests: z.array(
    z.object({ url: z.string(), state: z.enum(["open", "draft", "merged", "closed"]) }),
  ),
  question: z.string().optional(),
});
type Output = z.infer<typeof OrchestratorOutput>;

const RefShape = z.object({ threadId: z.string(), runId: z.string(), requestId: z.string() });
type Ref = z.infer<typeof RefShape>;

const Sent = z.object({ runId: z.string(), link: z.string().optional() });

const Waited = z.object({
  status: z.string(),
  timedOut: z.boolean(),
  output: z.unknown().optional(),
});

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function isOrchestratorRef(ref: string): boolean {
  return ref.startsWith(REF_PREFIX);
}

function refOf(ref: string): Ref {
  const parsed = RefShape.safeParse(parseJson(ref.slice(REF_PREFIX.length)));
  if (!parsed.success) throw new Error("This T3 Code request has a broken reference.");
  return parsed.data;
}

function encode(ref: Ref): string {
  return `${REF_PREFIX}${JSON.stringify(ref)}`;
}

const marker = (kind: "request" | "reply" | "cancel", requestId: string) =>
  `[tiny-agents ${kind} ${requestId}]`;

const RETURN_NOTE = (requestId: string) =>
  `Return the result through this message's structured output (t3_submit_output), with requestId "${requestId}". You may submit it in a later turn, after your delegates finish. Use status "needs_user" with a question when only the owner can decide, "failed" when the work cannot be done, and list every thread and pull request you used.`;

function requestMessage(input: WorkerStart): string {
  const id = input.key;
  return [
    marker("request", id),
    "tiny-agents hands you this coding request. Orchestrate it as you normally do: pick or launch the threads that do the work.",
    "",
    `Task: ${input.title.trim() || input.branch}`,
    ...(input.requester ? [`Asked by: ${input.requester} (a tiny-agents bot)`] : []),
    `Repository: ${input.repo}`,
    `T3 Code project: ${input.binding}`,
    `Where the code runs: a new worktree of that T3 Code project on the branch ${input.branch}, created from ${input.baseRef} on origin.`,
    ...(input.model ? [`Preferred model: ${input.model}`] : []),
    `Pull request: you own it. Open the pull request for ${input.branch} and merge it per the owner's merge rules; tiny-agents opens none. List every pull request in pullRequests with its state.`,
    RETURN_NOTE(id),
    "",
    "Request:",
    input.brief,
  ].join("\n");
}

function replyMessage(requestId: string, message: string): string {
  return [
    marker("reply", requestId),
    `The owner answers about the tiny-agents request ${requestId}.`,
    RETURN_NOTE(requestId),
    "",
    message,
  ].join("\n");
}

function cancelMessage(requestId: string): string {
  return [
    marker("cancel", requestId),
    `The owner stopped the tiny-agents request ${requestId}. Stop the work you started for it and do not open or merge anything more for it. No structured output is needed.`,
  ].join("\n");
}

function linesOf(output: Output): string {
  const links = [
    ...output.threads.map((thread) => `- Thread: ${thread.link}`),
    ...output.pullRequests.map((pull) => `- Pull request (${pull.state}): ${pull.url}`),
  ];
  return links.length ? `${output.summary}\n\n${links.join("\n")}` : output.summary;
}

function statusOfOutput(output: Output): WorkerStatus {
  switch (output.status) {
    case "done":
      return { state: "idle" };
    case "failed":
      return { state: "failed", note: linesOf(output) };
    case "needs_user":
      return { state: "needs_input", note: output.question?.trim() || output.summary };
  }
}

function resultOfOutput(output: Output): WorkerResult {
  const pull = output.pullRequests.find((p) => p.state !== "closed") ?? output.pullRequests[0];
  const thread = output.threads[0];
  return {
    summary: linesOf(output),
    ...(pull ? { pullRequestUrl: pull.url } : {}),
    ...(thread ? { url: thread.link } : {}),
    workerPullRequests: output.pullRequests,
  };
}

export function createOrchestrator(mcp: McpClient) {
  async function send(threadId: string, message: string, key: string, schema: boolean) {
    return mcp.call(
      "t3_thread_send",
      {
        threadId,
        message,
        mode: "queue",
        clientRequestId: key,
        ...(schema ? { outputSchema: ORCHESTRATOR_OUTPUT_SCHEMA } : {}),
      },
      Sent,
    );
  }

  async function waited(ref: Ref): Promise<Output | WorkerStatus> {
    const wait = await mcp.call(
      "t3_thread_wait",
      { threadId: ref.threadId, runId: ref.runId, untilOutput: true, timeoutMs: WAIT_MS },
      Waited,
    );
    if (wait.output !== undefined) {
      const output = OrchestratorOutput.safeParse(
        typeof wait.output === "string" ? parseJson(wait.output) : wait.output,
      );
      if (!output.success) {
        return {
          state: "failed",
          note: "The orchestrator thread returned a result that does not fit the tiny-agents schema.",
        };
      }
      return output.data;
    }
    if (wait.timedOut) return { state: wait.status === "queued" ? "queued" : "running" };
    return {
      state: "failed",
      note: `The orchestrator thread's turn for this request ended (${wait.status}) without returning a result.`,
    };
  }

  return {
    async start(
      threadId: string,
      input: WorkerStart,
    ): Promise<{ ref: string; url?: string } | { refused: string }> {
      try {
        const sent = await send(threadId, requestMessage(input), input.key, true);
        return {
          ref: encode({ threadId, runId: sent.runId, requestId: input.key }),
          ...(sent.link ? { url: sent.link } : {}),
        };
      } catch (error) {
        if (error instanceof T3Refused) return { refused: error.message };
        throw error;
      }
    },

    async send(ref: string, message: string, key: string): Promise<{ ref: string }> {
      const current = refOf(ref);
      const sent = await send(
        current.threadId,
        replyMessage(current.requestId, message),
        key,
        true,
      );
      return { ref: encode({ ...current, runId: sent.runId }) };
    },

    async status(ref: string): Promise<WorkerStatus> {
      const found = await waited(refOf(ref));
      return "requestId" in found ? statusOfOutput(found) : found;
    },

    async result(ref: string): Promise<WorkerResult> {
      const found = await waited(refOf(ref));
      if ("requestId" in found) return resultOfOutput(found);
      return { summary: found.note ?? "The orchestrator thread has not returned a result yet." };
    },

    async cancel(ref: string): Promise<void> {
      const { threadId, requestId, runId } = refOf(ref);
      await send(threadId, cancelMessage(requestId), `${requestId}-cancel-${runId}`, false);
    },
  };
}
