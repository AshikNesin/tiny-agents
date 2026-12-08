import { randomUUID } from "node:crypto";
import { z } from "zod";

const InstaboxStateSchema = z.enum([
  "creating",
  "starting",
  "running",
  "stopping",
  "stopped",
  "suspending",
  "suspended",
  "resuming",
  "deleting",
  "deleted",
  "error",
]);

export type InstaboxState = z.infer<typeof InstaboxStateSchema>;

const MachineSchema = z.object({ id: z.string(), name: z.string(), state: InstaboxStateSchema });

export type InstaboxMachineInfo = z.infer<typeof MachineSchema>;

const MachinePageSchema = z.object({
  machines: z.array(MachineSchema),
  nextCursor: z.string().nullable().optional(),
});

const SshLoginSchema = z.object({
  host: z.string(),
  port: z.number(),
  token: z.string(),
  hostKeyFingerprint: z.string(),
});

export type InstaboxSshLogin = z.infer<typeof SshLoginSchema>;

const OperationSchema = z.object({
  id: z.string(),
  machineId: z.string(),
  type: z.string(),
  state: z.enum(["queued", "running", "succeeded", "failed"]),
  error: z.object({ code: z.string().optional(), message: z.string().optional() }).nullish(),
});

type Operation = z.infer<typeof OperationSchema>;

const ErrorBodySchema = z.object({
  error: z.object({ code: z.string().optional(), message: z.string().optional() }).optional(),
});

export interface InstaboxApi {
  findByName(name: string): Promise<InstaboxMachineInfo | undefined>;
  create(name: string, templateId: string): Promise<InstaboxMachineInfo>;
  get(id: string): Promise<InstaboxMachineInfo | undefined>;
  wake(id: string): Promise<InstaboxMachineInfo>;
  start(id: string): Promise<InstaboxMachineInfo>;
  sshLogin(id: string): Promise<InstaboxSshLogin>;
}

export class InstaboxApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message);
  }
}

export interface InstaboxHttpOptions {
  apiKey: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  sshTokenTtlSeconds?: number;
  pollWait?: string;
  requestTimeoutMs?: number;
  operationTimeoutMs?: number;
  now?: () => number;
}

const BASE_URL = "https://api.instabox.sh";
const SSH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;
const SSH_TOKEN_NAME = "tiny-agents";
const REQUEST_TIMEOUT_MS = 60_000;
const OPERATION_TIMEOUT_MS = 5 * 60_000;

export function instaboxHttpApi(options: InstaboxHttpOptions): InstaboxApi {
  const baseUrl = options.baseUrl ?? BASE_URL;
  const doFetch = options.fetch ?? fetch;
  const ttlSeconds = options.sshTokenTtlSeconds ?? SSH_TOKEN_TTL_SECONDS;
  const pollWait = options.pollWait ?? "25s";
  const requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  const operationTimeoutMs = options.operationTimeoutMs ?? OPERATION_TIMEOUT_MS;
  const now = options.now ?? Date.now;

  const call = async <T>(
    schema: z.ZodType<T>,
    method: string,
    path: string,
    body?: unknown,
    idempotent = false,
  ): Promise<T> => {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${options.apiKey}`,
      Accept: "application/json",
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (idempotent) headers["Idempotency-Key"] = randomUUID();
    let response: Response;
    let text: string;
    try {
      response = await doFetch(baseUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
      text = await response.text();
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new Error(
          `Instabox did not answer ${method} ${path} within ${requestTimeoutMs / 1000} seconds.`,
          { cause: error },
        );
      }
      throw error;
    }
    if (!response.ok) {
      const parsed = errorBody(text);
      const code = parsed?.error?.code;
      const detail = parsed?.error?.message ?? text.slice(0, 200);
      throw new InstaboxApiError(
        response.status,
        code,
        `Instabox ${method} ${path} answered ${response.status}${code ? ` ${code}` : ""}: ${detail}`,
      );
    }
    const parsed = schema.safeParse(JSON.parse(text));
    if (!parsed.success) {
      throw new Error(
        `Instabox's answer to ${method} ${path} does not fit its shape: ${z.prettifyError(parsed.error)}`,
      );
    }
    return parsed.data;
  };

  const settle = async (operation: Operation): Promise<Operation> => {
    let op = operation;
    const deadline = now() + operationTimeoutMs;
    while (op.state !== "succeeded" && op.state !== "failed") {
      if (now() >= deadline) {
        throw new Error(
          `Instabox did not finish ${op.type} on the sandbox ${op.machineId} within ${operationTimeoutMs / 60_000} minutes. Check the machine in the Instabox dashboard.`,
        );
      }
      op = await call(OperationSchema, "GET", `/v1/operations/${op.id}?wait=${pollWait}`);
    }
    if (op.state === "failed") {
      const reason = op.error?.message ?? op.error?.code ?? "no reason given";
      throw new Error(`Instabox could not ${op.type} the sandbox ${op.machineId}: ${reason}`);
    }
    return op;
  };

  const get = async (id: string): Promise<InstaboxMachineInfo | undefined> => {
    try {
      return await call(MachineSchema, "GET", `/v1/machines/${id}`);
    } catch (error) {
      if (error instanceof InstaboxApiError && error.status === 404) return undefined;
      throw error;
    }
  };

  const mustGet = async (id: string): Promise<InstaboxMachineInfo> => {
    const info = await get(id);
    if (!info) throw new Error(`The Instabox sandbox ${id} is gone.`);
    return info;
  };

  return {
    async findByName(name) {
      let cursor: string | null = null;
      do {
        const query: string = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
        const page = await call(MachinePageSchema, "GET", `/v1/machines${query}`);
        const found = page.machines.find((machine) => machine.name === name);
        if (found) return found;
        cursor = page.nextCursor ?? null;
      } while (cursor);
      return undefined;
    },
    async create(name, templateId) {
      const op = await settle(
        await call(OperationSchema, "POST", "/v1/machines", { name, templateId }, true),
      );
      return mustGet(op.machineId);
    },
    get,
    async wake(id) {
      return call(MachineSchema, "POST", `/v1/machines/${id}/wake`, {});
    },
    async start(id) {
      await settle(await call(OperationSchema, "POST", `/v1/machines/${id}/start`, {}, true));
      return mustGet(id);
    },
    async sshLogin(id) {
      return call(SshLoginSchema, "POST", `/v1/machines/${id}/ssh-tokens`, {
        name: SSH_TOKEN_NAME,
        ttlSeconds,
      });
    },
  };
}

function errorBody(text: string): z.infer<typeof ErrorBodySchema> | undefined {
  try {
    return ErrorBodySchema.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}
