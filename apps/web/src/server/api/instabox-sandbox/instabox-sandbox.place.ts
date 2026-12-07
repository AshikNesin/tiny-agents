import { instaboxHttpApi, instaboxMachine } from "@tiny-agents/instabox";
import { appEnv, type AppEnv } from "../../env";
import { readSetting } from "../options/options";
import { oneWord } from "../options/option-checks";
import {
  misconfiguredMachine,
  settingsOrProblem,
  type SandboxPlace,
} from "../sandbox/sandbox-place";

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
    problem: oneWord("a template"),
    label: "Instabox template",
    hint: "What a new machine starts from. The free plan allows only agent-browser. Empty uses agent-browser.",
    placeholder: "agent-browser",
  },
} as const satisfies SandboxPlace["options"];

type InstaboxSetting = keyof typeof OPTIONS;

const read = (key: InstaboxSetting, env: AppEnv) => readSetting(key, OPTIONS[key], env);

interface InstaboxSettings {
  apiKey: string;
  name: string;
  templateId?: string;
}

const MACHINE_NAME = "tiny-agents";

export function instaboxSettings(env: AppEnv = appEnv()): InstaboxSettings {
  const apiKey = read("instaboxApiKey", env);
  if (!apiKey) {
    throw new Error(
      "The sandbox runs on Instabox but has no API key. Add it in Settings → Features → Sandbox.",
    );
  }
  return {
    apiKey,
    name: read("instaboxMachine", env) ?? MACHINE_NAME,
    templateId: read("instaboxTemplate", env),
  };
}

export const instaboxPlace: SandboxPlace<InstaboxSetting> = {
  id: "instabox",
  label: "Instabox",
  note: "Instabox runs the machine and can see what runs on it. The server must reach ssh.instabox.sh on port 2222.",
  inSettings: true,
  options: OPTIONS,
  target({ env }) {
    const settings = settingsOrProblem(() => instaboxSettings(env));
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
