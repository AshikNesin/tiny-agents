import { resolve } from "node:path";
import {
  createLocalSandboxConnection,
  type PlaceSettings,
  type WorkspaceAccess,
} from "@tiny-agents/sandbox";
import type { AppEnv } from "../../env";
import type { AppSandboxPlace } from "../sandbox/sandbox-place";

const VALID_ACCESS: ReadonlySet<string> = new Set(["rw", "ro", "none"]);

const OPTIONS = {
  localSandboxWorkspace: {
    label: "Workspace directory",
    hint: "Host folder exposed as the sandbox workspace. Empty uses ./data/sandbox-workspace.",
    placeholder: "./data/sandbox-workspace",
  },
  localSandboxAccess: {
    label: "Workspace access",
    hint: "rw (default), ro (read-only), or none (ephemeral scratch only).",
    placeholder: "rw",
    problem: (value: string) =>
      VALID_ACCESS.has(value) ? undefined : `"${value}" must be rw, ro, or none.`,
  },
} as const satisfies AppSandboxPlace["options"];

type LocalSetting = keyof typeof OPTIONS;

function readWorkspace(input: PlaceSettings<LocalSetting, AppEnv>): string {
  return resolve(input.setting("localSandboxWorkspace") || "data/sandbox-workspace");
}

function readAccess(input: PlaceSettings<LocalSetting, AppEnv>): WorkspaceAccess {
  const raw = input.setting("localSandboxAccess") || "rw";
  return VALID_ACCESS.has(raw) ? (raw as WorkspaceAccess) : "rw";
}

export const localSandboxPlace: AppSandboxPlace<LocalSetting> = {
  id: "local",
  label: "Local sandbox (OS-isolated)",
  note: "Zero-config local sandbox using bubblewrap (Linux), Seatbelt (macOS), or workspace-scoped processes — no SSH keys or Docker required.",
  inSettings: true,
  options: OPTIONS,
  setupHint() {
    return undefined;
  },
  target(input) {
    const workspaceDir = readWorkspace(input);
    const workspaceAccess = readAccess(input);
    return {
      key: JSON.stringify({ workspaceDir, workspaceAccess }),
      connection: () => createLocalSandboxConnection({ workspaceDir, workspaceAccess }),
    };
  },
};
