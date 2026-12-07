import type { HostKeyStore, SshEndpoint } from "../ssh/connection";
import type { SandboxMachine } from "../ssh/machine";
import { InstaboxApiError, type InstaboxApi, type InstaboxMachineInfo } from "./api";

export interface InstaboxMachineOptions {
  api: InstaboxApi;
  name: string;
  templateId?: string;
}

export const INSTABOX_DEFAULT_TEMPLATE = "agent-browser";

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

  const bringUp = async (info: InstaboxMachineInfo): Promise<InstaboxMachineInfo> => {
    if (info.state === "running") return info;
    if (info.state === "stopped" || info.state === "suspended") return api.start(info.id);
    throw new Error(
      `The Instabox sandbox ${name} is ${info.state}, so it can't take a connection yet. Try again in a moment.`,
    );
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
