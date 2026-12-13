import { createHash } from "node:crypto";
import { z } from "zod";
import type {
  CodeWorker,
  WorkerResult,
  WorkerStart,
  WorkerStatus,
} from "@tiny-agents/code/contracts";

export interface AmpWorkerOptions {
  token: () => string | undefined;
  fetch?: typeof fetch;
  baseUrl?: string;
}

const DEFAULT_BASE_URL = "https://ampcode.com/api/v2";
const TIMEOUT_MS = 30_000;
const PROBE_THREAD = "T-00000000-0000-0000-0000-000000000000";
const SCOPES = "amp.api:threads:write, amp.api:threads.meta:read, amp.api:threads.contents:read";
const NO_TOKEN = "Add the Amp access token in Settings, Projects, Outside workers.";
const ID_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const PROJECT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PROJECT_NAME = /^[\w.-]+\/[\w.-]+$/;

const Created = z.object({
  thread: z.object({ id: z.string().min(1), url: z.string().optional() }),
});

const Metadata = z.object({
  agentState: z.object({ state: z.string() }).optional(),
});

const Messages = z.object({
  messages: z.array(
    z.object({
      role: z.string(),
      content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
    }),
  ),
});

const Failure = z
  .union([z.object({ error: z.string() }), z.object({ message: z.string() })])
  .transform((body) => ("error" in body ? body.error : body.message));

class AmpRefusal extends Error {
  constructor(
    readonly status: number,
    readonly said: string,
    message: string,
  ) {
    super(message);
    this.name = "AmpRefusal";
  }
}

export function ampMessageId(key: string): string {
  const digest = createHash("sha256").update(key).digest();
  let id = "M-";
  for (let i = 0; i < 22; i++) id += ID_ALPHABET[digest[i]! % ID_ALPHABET.length];
  return id;
}

function keyLabel(key: string): string {
  const safe = key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `key-${safe}`.slice(0, 32);
}

function instructions(input: WorkerStart): string {
  return [
    `Repository: ${input.repo}`,
    `Create the branch ${input.branch} starting from ${input.baseRef} and do all the work on it.`,
    `Commit your changes there and push the branch ${input.branch} to the remote.`,
    "Do not open a pull request: the app that sent this opens it.",
    "End with a short summary of what changed and how you verified it.",
    "",
    "Task:",
    input.brief,
  ].join("\n");
}

function bindingProblem(value: string): string | undefined {
  const project = value.trim();
  if (!project) return "Enter the Amp project, as namespace/name or its id.";
  if (PROJECT_ID.test(project) || PROJECT_NAME.test(project)) return undefined;
  return "The Amp project is namespace/name (for example acme/website) or the project's id, not a URL.";
}

export function createAmpWorker(options: AmpWorkerOptions): CodeWorker {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");

  async function call<T>(
    method: "GET" | "POST",
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const token = options.token();
    if (!token) throw new Error(NO_TOKEN);
    const send = options.fetch ?? fetch;
    const response = await send(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    if (!response.ok) {
      const failure = Failure.safeParse(json);
      const said = failure.success ? failure.data : text.slice(0, 200).trim();
      const scope =
        response.status === 401 || response.status === 403
          ? ` The Amp access token may be wrong or lack a scope (${SCOPES}).`
          : "";
      throw new AmpRefusal(
        response.status,
        said,
        `Amp answered ${response.status}${said ? `: ${said}` : ""} (${method} ${path}).${scope}`,
      );
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new Error(
        `Amp answered ${response.status} with a body this app cannot read (${method} ${path}).`,
      );
    }
    return parsed.data;
  }

  const thread = (ref: string) => `/threads/${encodeURIComponent(ref)}`;

  return {
    id: "amp",
    label: "Amp",
    capabilities: { cancel: false, steer: true, idempotentStart: false },
    binding: {
      label: "Amp project",
      hint: "The project's namespace/name or id at ampcode.com. The project decides which repository Amp works in.",
      placeholder: "acme/website",
      problem: bindingProblem,
    },

    problem: () => (options.token() ? undefined : NO_TOKEN),

    async check() {
      const token = options.token();
      if (!token) return NO_TOKEN;
      const send = options.fetch ?? fetch;
      let response: Response;
      try {
        response = await send(`${baseUrl}${thread(PROBE_THREAD)}/metadata`, {
          headers: { authorization: `Bearer ${token}`, accept: "application/json" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (error) {
        return `Cannot reach Amp: ${error instanceof Error ? error.message : String(error)}`;
      }
      if (response.status === 404) return undefined;
      const text = await response.text();
      let json: unknown;
      try {
        json = text ? JSON.parse(text) : undefined;
      } catch {
        json = undefined;
      }
      const failure = Failure.safeParse(json);
      const said = failure.success ? failure.data : text.slice(0, 200).trim();
      return response.status === 401 || response.status === 403
        ? `Amp refused the access token${said ? `: ${said}` : ""}. Make a new one with the scopes ${SCOPES}.`
        : `Amp answered ${response.status}${said ? `: ${said}` : ""} when the token was checked.`;
    },

    async start(input) {
      const project = input.binding.trim();
      const created = await call(
        "POST",
        "/threads",
        {
          message: instructions(input),
          title: input.title,
          labels: ["tiny-agents", keyLabel(input.key)],
          ...(project ? { project } : {}),
          ...(input.model ? { model: input.model } : {}),
        },
        Created,
      ).catch((error: unknown) => {
        if (error instanceof AmpRefusal && error.status === 404 && /project/i.test(error.said)) {
          throw new Error(
            `Amp has no project "${project}" that this token can use. In the project's settings, set Amp project to an Amp project's namespace/name or id as ampcode.com shows it, which is not always the GitHub owner/repo.`,
            { cause: error },
          );
        }
        throw error;
      });
      const { id, url } = created.thread;
      return { ref: id, ...(url ? { url } : {}) };
    },

    async send(ref, message, { key, steer }) {
      await call(
        "POST",
        `${thread(ref)}/messages`,
        { message, messageID: ampMessageId(key), steer },
        z.unknown(),
      );
    },

    async status(ref): Promise<WorkerStatus> {
      const metadata = await call("GET", `${thread(ref)}/metadata`, undefined, Metadata);
      const state = metadata.agentState?.state;
      switch (state) {
        case undefined:
          return { state: "queued" };
        case "working":
          return { state: "running" };
        case "idle":
          return { state: "idle" };
        case "awaiting_approval":
          return {
            state: "needs_input",
            note: "Amp is waiting for an approval. Open the thread to answer it.",
          };
        case "error":
          return { state: "failed", note: "Amp stopped with an error. Open the thread to see it." };
        default:
          throw new Error(`Amp reported a thread state this app does not know: ${state}.`);
      }
    },

    async result(ref): Promise<WorkerResult> {
      const payload = await call("GET", `${thread(ref)}/messages`, undefined, Messages);
      const last = payload.messages.findLast((message) => message.role === "assistant");
      const summary = (last?.content ?? [])
        .flatMap((block) => (block.type === "text" && block.text ? [block.text] : []))
        .join("\n\n")
        .trim();
      return { summary };
    },
  };
}
