import { misconfiguredMachine, settingsOrProblem, type SandboxPlace } from "@tiny-agents/sandbox";
import { instaboxHttpApi } from "./api";
import { instaboxMachine } from "./machine";

const OPTIONS = {
  instaboxApiKey: {
    secret: true,
    problem: (value: string) =>
      /^ibk_\S+$/.test(value) ? undefined : "This is not an Instabox API key, which starts ibk_.",
    label: "Instabox API key",
    hint: "A key from the Instabox dashboard with machines:read and machines:write. It stays in this app.",
  },
  instaboxMachine: {
    problem: (value: string) =>
      /^[a-z0-9][a-z0-9-]{0,62}$/.test(value)
        ? undefined
        : `"${value}" is not a machine name: lowercase letters, digits and -, starting with a letter or digit.`,
    label: "Instabox machine name",
    hint: "The machine bots use. It is created if no machine has this name. Empty uses tiny-agents.",
    placeholder: "tiny-agents",
  },
  instaboxTemplate: {
    problem: (value: string) =>
      /^\S+$/.test(value) ? undefined : `"${value}" is not a template: remove the spaces.`,
    label: "Instabox template",
    hint: "What a new machine starts from. The free plan allows only agent-browser. Empty uses agent-browser.",
    placeholder: "agent-browser",
  },
} as const;

export type InstaboxSetting = keyof typeof OPTIONS;

export interface InstaboxSettings {
  apiKey: string;
  name: string;
  templateId?: string;
}

const MACHINE_NAME = "tiny-agents";

export function instaboxSettings(
  setting: (key: InstaboxSetting) => string | undefined,
): InstaboxSettings {
  const apiKey = setting("instaboxApiKey");
  if (!apiKey) {
    throw new Error(
      "The sandbox runs on Instabox but has no API key. Add it in Settings → Features → Sandbox.",
    );
  }
  return {
    apiKey,
    name: setting("instaboxMachine") ?? MACHINE_NAME,
    templateId: setting("instaboxTemplate"),
  };
}

export const instaboxPlace: SandboxPlace<InstaboxSetting> = {
  id: "instabox",
  label: "Instabox",
  note: "Instabox runs the machine and can see what runs on it. The server must reach ssh.instabox.sh on port 2222.",
  inSettings: true,
  options: OPTIONS,
  target({ setting }) {
    const settings = settingsOrProblem(() => instaboxSettings(setting));
    if (settings instanceof Error) {
      return {
        key: JSON.stringify(settings.message),
        machine: misconfiguredMachine("instabox", settings),
      };
    }
    const machine = instaboxMachine({
      api: instaboxHttpApi({ apiKey: settings.apiKey }),
      name: settings.name,
      templateId: settings.templateId,
    });
    return { key: JSON.stringify(settings), machine };
  },
  configured: () => true,
};
