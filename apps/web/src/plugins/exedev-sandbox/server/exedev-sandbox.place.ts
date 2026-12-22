import { settingsPlace } from "@tiny-agents/sandbox";
import { EXEDEV_NAME, exedevHttpApi, exedevMachine } from "@tiny-agents/sandbox-sdk/exedev";
import type { AppSandboxPlace } from "../../../server/api/sandbox/sandbox-place";

const OPTIONS = {
  exedevToken: {
    secret: true,
    problem: (value: string) =>
      /^exe[01]\.\S+$/.test(value)
        ? undefined
        : "This is not an exe.dev API token, which starts exe0. or exe1.",
    label: "exe.dev API token",
    hint: "Make it with: ssh exe.dev ssh-key generate-api-key --label=tiny-agents --tag=tiny-agents --cmds='ls,new,resume,ssh-key add' --exp=365d. It stays in this app.",
  },
  exedevVm: {
    problem: (value: string) =>
      EXEDEV_NAME.test(value)
        ? undefined
        : `"${value}" is not a VM name: lowercase letters, digits and -, starting with a letter or digit.`,
    label: "exe.dev VM name",
    hint: "Empty uses the VM tagged tiny-agents, and creates one if there is none. A VM you name needs that tag too when the token was made with --tag=tiny-agents.",
    placeholder: "tagged tiny-agents",
  },
} as const;

type ExedevSetting = keyof typeof OPTIONS;

interface ExedevSettings {
  token: string;
  vm?: string;
}

function exedevSettings(setting: (key: ExedevSetting) => string | undefined): ExedevSettings {
  const token = setting("exedevToken");
  if (!token) {
    throw new Error(
      "The sandbox runs on exe.dev but has no API token. Add it in Settings → Features → Sandbox.",
    );
  }
  return { token, vm: setting("exedevVm") };
}

export const exedevPlace: AppSandboxPlace<ExedevSetting> = settingsPlace({
  id: "exedev",
  label: "exe.dev",
  note: "exe.dev runs the VM and can see what runs on it. You need an exe.dev plan, and the server must reach <vm>.exe.xyz on port 22.",
  inSettings: true,
  options: OPTIONS,
  settings: ({ setting }) => exedevSettings(setting),
  machine: (settings, { hostKeys }) =>
    exedevMachine({
      api: exedevHttpApi({ token: settings.token }),
      token: settings.token,
      vm: settings.vm,
      hostKeys,
    }),
});
