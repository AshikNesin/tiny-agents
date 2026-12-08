import { z } from "zod";
import { parseJson } from "../json";

const VmSchema = z.object({
  vm_name: z.string(),
  ssh_dest: z.string(),
  status: z.string(),
  tags: z.array(z.string()).optional(),
  ssh_user: z.string().optional(),
});

export type ExedevVm = z.infer<typeof VmSchema>;

const ListSchema = z.object({ vms: z.array(VmSchema) });

const AnySchema = z.unknown();

const ErrorBodySchema = z.object({ error: z.string() });

export interface ExedevApi {
  list(): Promise<ExedevVm[]>;
  create(tag: string): Promise<void>;
  resume(vm: string): Promise<void>;
  addVmKey(vm: string, publicKey: string): Promise<void>;
}

export class ExedevApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface ExedevHttpOptions {
  token: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  requestTimeoutMs?: number;
  createTimeoutMs?: number;
}

const BASE_URL = "https://exe.dev";
const REQUEST_TIMEOUT_MS = 60_000;
const CREATE_TIMEOUT_MS = 10 * 60_000;
const ALREADY_ADDED = /already associated/i;
export const EXEDEV_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const PUBLIC_KEY = /^ssh-[a-z0-9-]+ [A-Za-z0-9+/]+=* [A-Za-z0-9._-]+$/;

function checked(what: string, value: string, pattern: RegExp): string {
  if (!pattern.test(value)) {
    throw new Error(`${JSON.stringify(value)} is not ${what} exe.dev takes, so it was not sent.`);
  }
  return value;
}

export function exedevHttpApi(options: ExedevHttpOptions): ExedevApi {
  const baseUrl = options.baseUrl ?? BASE_URL;
  const doFetch = options.fetch ?? fetch;
  const requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  const createTimeoutMs = options.createTimeoutMs ?? CREATE_TIMEOUT_MS;

  const exec = async <T>(
    schema: z.ZodType<T>,
    command: string,
    timeoutMs = requestTimeoutMs,
  ): Promise<T> => {
    const verb = command.split(" ")[0]!;
    let response: Response;
    let text: string;
    try {
      response = await doFetch(`${baseUrl}/exec`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.token}`,
          Accept: "application/json",
          "Content-Type": "text/plain",
        },
        body: command,
        signal: AbortSignal.timeout(timeoutMs),
      });
      text = await response.text();
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new Error(`exe.dev did not answer ${verb} within ${timeoutMs / 1000} seconds.`, {
          cause: error,
        });
      }
      throw error;
    }
    if (!response.ok) {
      const detail = errorMessage(text) ?? text.slice(0, 200);
      const hint =
        response.status === 401
          ? " The token is wrong or has expired: make a new one and paste it in Settings."
          : response.status === 403
            ? ` The token does not allow ${verb}: make one with --cmds='ls,new,resume,ssh-key add'.`
            : "";
      throw new ExedevApiError(
        response.status,
        `exe.dev ${verb} answered ${response.status}: ${detail}.${hint}`,
      );
    }
    return parseJson(`exe.dev's answer to ${verb}`, text, schema);
  };

  return {
    async list() {
      return (await exec(ListSchema, "ls --json")).vms;
    },
    async create(tag) {
      await exec(
        AnySchema,
        `new --json --no-email --tag=${checked("a tag", tag, EXEDEV_NAME)}`,
        createTimeoutMs,
      );
    },
    async resume(vm) {
      await exec(AnySchema, `resume --json ${checked("a VM name", vm, EXEDEV_NAME)}`);
    },
    async addVmKey(vm, publicKey) {
      try {
        await exec(
          AnySchema,
          `ssh-key add --json --vm=${checked("a VM name", vm, EXEDEV_NAME)} '${checked("an SSH public key", publicKey, PUBLIC_KEY)}'`,
        );
      } catch (error) {
        if (error instanceof ExedevApiError && ALREADY_ADDED.test(error.message)) return;
        throw error;
      }
    },
  };
}

function errorMessage(text: string): string | undefined {
  try {
    return ErrorBodySchema.safeParse(JSON.parse(text)).data?.error;
  } catch {
    return undefined;
  }
}
