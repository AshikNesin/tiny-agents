import { resolve } from "node:path";
import {
  createLocalSandboxConnection,
  detectLocalIsolation,
  misconfiguredMachine,
  type PlaceSettings,
  type WorkspaceAccess,
} from "@tiny-agents/sandbox";
import type { AppEnv } from "../../../server/env";
import type { AppSandboxPlace } from "../../../server/api/sandbox/sandbox-place";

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

const NO_ISOLATION_HINT =
  "Install bubblewrap (bwrap) on Linux or run on macOS (Seatbelt) to use the local OS-isolated sandbox.";

export const localSandboxPlace: AppSandboxPlace<LocalSetting> = {
  id: "local",
  label: "Local sandbox (OS-isolated)",
  note: "Zero-config local sandbox using bubblewrap (Linux) or Seatbelt (macOS) — no SSH keys or Docker required.",
  inSettings: true,
  options: OPTIONS,
  setupHint() {
    return detectLocalIsolation() ? undefined : NO_ISOLATION_HINT;
  },
  target(input) {
    const workspaceDir = readWorkspace(input);
    const workspaceAccess = readAccess(input);
    if (!detectLocalIsolation()) {
      return {
        key: JSON.stringify({ workspaceDir, workspaceAccess, unavailable: true }),
        machine: misconfiguredMachine("local", new Error(NO_ISOLATION_HINT)),
      };
    }
    return {
      key: JSON.stringify({ workspaceDir, workspaceAccess }),
      connection: () => createLocalSandboxConnection({ workspaceDir, workspaceAccess }),
    };
  },
};
