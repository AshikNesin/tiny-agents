import { createMemoryHostKeyStore, type HostKeyStore, type SshEndpoint } from "../ssh/connection";
import type { SandboxMachine } from "../ssh/machine";
import { pollUntil, singleFlight } from "../ready";
import type { ExedevApi, ExedevVm } from "./api";
import { exedevSshKey } from "./key";

export interface ExedevMachineOptions {
  api: ExedevApi;
  token: string;
  vm?: string;
  tag?: string;
  hostKeys?: HostKeyStore;
  port?: number;
  settleTimeoutMs?: number;
  pollMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export const EXEDEV_DEFAULT_TAG = "tiny-agents";
export const EXEDEV_DEFAULT_USER = "exedev";

const SETTLE_TIMEOUT_MS = 3 * 60_000;
const POLL_MS = 2_000;

export function exedevMachine(options: ExedevMachineOptions): SandboxMachine {
  const { api, token } = options;
  const tag = options.tag ?? EXEDEV_DEFAULT_TAG;
  const settleTimeoutMs = options.settleTimeoutMs ?? SETTLE_TIMEOUT_MS;
  const pollMs = options.pollMs ?? POLL_MS;
  const hostKeys = options.hostKeys ?? createMemoryHostKeyStore();
  const keyed = new Set<string>();
  let current: ExedevVm | undefined;

  const choose = (vms: ExedevVm[]): ExedevVm | undefined => {
    if (options.vm) {
      const named = vms.find((vm) => vm.vm_name === options.vm);
      if (!named) {
        throw new Error(
          `The token sees no exe.dev VM named ${options.vm}. Check the name in Settings; a token made with --tag=${tag} sees only VMs with that tag. Or empty the name to use the VM tagged ${tag}.`,
        );
      }
      return named;
    }
    const tagged = vms.filter((vm) => vm.tags?.includes(tag));
    if (tagged.length > 1) {
      throw new Error(
        `${tagged.length} exe.dev VMs are tagged ${tag} (${tagged.map((vm) => vm.vm_name).join(", ")}). Name the one to use in Settings.`,
      );
    }
    return tagged[0];
  };

  const locate = async (): Promise<ExedevVm> => {
    const found = choose(await api.list());
    if (found) return found;
    await api.create(tag);
    const made = choose(await api.list());
    if (!made) throw new Error(`exe.dev made a VM, but none is tagged ${tag}.`);
    return made;
  };

  const running = async (vm: ExedevVm): Promise<ExedevVm> => {
    if (vm.status === "running") return vm;
    if (vm.status === "paused") await api.resume(vm.vm_name);
    const seen = async (): Promise<ExedevVm> => {
      const found = (await api.list()).find((each) => each.vm_name === vm.vm_name);
      if (!found) throw new Error(`The exe.dev VM ${vm.vm_name} is gone.`);
      return found;
    };
    return pollUntil({
      first: await seen(),
      next: seen,
      done: (latest) => latest.status === "running",
      timedOut: (latest) =>
        new Error(
          `The exe.dev VM ${vm.vm_name} has been ${latest.status} for over ${settleTimeoutMs / 60_000} minutes. Check it at exe.dev.`,
        ),
      timeoutMs: settleTimeoutMs,
      pollMs,
      now: options.now,
      sleep: options.sleep,
    });
  };

  const prepared = singleFlight(async () => {
    const vm = await running(await locate());
    if (!keyed.has(vm.vm_name)) {
      await api.addVmKey(vm.vm_name, exedevSshKey(token, vm.vm_name).publicKey);
      keyed.add(vm.vm_name);
    }
    current = vm;
  });

  return {
    label: `exedev:${options.vm ?? tag}`,

    async ready() {
      await prepared();
    },

    async dial(): Promise<SshEndpoint> {
      if (!current) throw new Error("The exe.dev sandbox is not ready.");
      return {
        host: current.ssh_dest,
        port: options.port ?? 22,
        user: current.ssh_user ?? EXEDEV_DEFAULT_USER,
        hostKeys,
        privateKey: exedevSshKey(token, current.vm_name).privateKey,
      };
    },
  };
}
