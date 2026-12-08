import type { HostKeyStore, SshEndpoint } from "../ssh/connection";
import type { SandboxMachine } from "../ssh/machine";
import {
  InstaboxApiError,
  type InstaboxApi,
  type InstaboxMachineInfo,
  type InstaboxState,
} from "./api";

export interface InstaboxMachineOptions {
  api: InstaboxApi;
  name: string;
  templateId?: string;
  settleTimeoutMs?: number;
  pollMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export const INSTABOX_DEFAULT_TEMPLATE = "agent-browser";

const SETTLE_TIMEOUT_MS = 3 * 60_000;
const POLL_MS = 2_000;
const BUSY: readonly InstaboxState[] = [
  "creating",
  "starting",
  "stopping",
  "suspending",
  "resuming",
];
const BROKEN: readonly InstaboxState[] = ["error", "deleting", "deleted"];

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function instaboxHostKeyHash(fingerprint: string): string {
  const base64 = fingerprint.replace(/^sha256:/i, "");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  return `sha256:${padded}`;
}

function pinnedHostKey(fingerprint: string): HostKeyStore {
  const hash = instaboxHostKeyHash(fingerprint);
  return {
    async get() {
      return hash;
    },
    async set() {},
  };
}

export function instaboxMachine(options: InstaboxMachineOptions): SandboxMachine {
  const { api, name } = options;
  const templateId = options.templateId ?? INSTABOX_DEFAULT_TEMPLATE;
  const settleTimeoutMs = options.settleTimeoutMs ?? SETTLE_TIMEOUT_MS;
  const pollMs = options.pollMs ?? POLL_MS;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? pause;
  let id: string | undefined;
  let preparing: Promise<string> | undefined;

  const locate = async (): Promise<InstaboxMachineInfo> =>
    (await api.findByName(name)) ?? (await api.create(name, templateId));

  const wake = async (machineId: string): Promise<InstaboxMachineInfo> => {
    try {
      return await api.wake(machineId);
    } catch (error) {
      if (!(error instanceof InstaboxApiError)) throw error;
      if (error.status === 404) return api.wake((await locate()).id);
      if (error.status !== 409) throw error;
      const info = await api.get(machineId);
      if (!info) return api.wake((await locate()).id);
      return info;
    }
  };

  const settled = async (info: InstaboxMachineInfo): Promise<InstaboxMachineInfo> => {
    const deadline = now() + settleTimeoutMs;
    let current = info;
    while (BUSY.includes(current.state)) {
      if (now() >= deadline) {
        throw new Error(
          `The Instabox sandbox ${name} has been ${current.state} for over ${settleTimeoutMs / 60_000} minutes. Check it in the Instabox dashboard.`,
        );
      }
      await sleep(pollMs);
      current = (await api.get(current.id)) ?? (await locate());
    }
    return current;
  };

  const bringUp = async (woken: InstaboxMachineInfo): Promise<InstaboxMachineInfo> => {
    const info = await settled(woken);
    if (info.state === "running") return info;
    if (info.state === "stopped" || info.state === "suspended") return api.start(info.id);
    if (info.state === "deleted") {
      const fresh = await locate();
      if (fresh.id !== info.id) return bringUp(fresh);
    }
    if (BROKEN.includes(info.state)) {
      throw new Error(
        `The Instabox sandbox ${name} is ${info.state} and won't recover on its own. Fix or delete it in the Instabox dashboard; the app creates a new one named ${name} once it is gone.`,
      );
    }
    throw new Error(`The Instabox sandbox ${name} is ${info.state}, which the app doesn't know.`);
  };

  const prepare = async (): Promise<string> => {
    id ??= (await locate()).id;
    const running = await bringUp(await wake(id));
    id = running.id;
    return running.id;
  };

  return {
    label: `instabox:${name}`,

    async ready() {
      preparing ??= prepare().finally(() => {
        preparing = undefined;
      });
      await preparing;
    },

    async dial(): Promise<SshEndpoint> {
      if (!id) throw new Error(`The Instabox sandbox ${name} is not ready.`);
      const login = await api.sshLogin(id);
      return {
        host: login.host,
        port: login.port,
        user: login.token,
        hostKeys: pinnedHostKey(login.hostKeyFingerprint),
      };
    },
  };
}
