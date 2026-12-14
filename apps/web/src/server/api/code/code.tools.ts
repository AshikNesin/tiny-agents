import type { ToolChoice } from "@tiny-agents/code/contracts";
import { toolChoices, usableTools } from "../bots/tool-choices";
import { connectionCapabilityId } from "../bots/bot-toolkits";
import { ownerToolPermissions } from "../bots/tool-permissions";
import { getConnectionManager, type ConnectionManager } from "../connections/connections.manager";
import { shQuote, type SandboxConnection } from "@tiny-agents/sandbox";
import { reachedConnections, reachedSkills } from "../bots/bot-reach";
import { skillHeading } from "../skills/skills.parse";

type Connections = Pick<ConnectionManager, "call" | "status">;

export async function sharedConnectionToolkits(): Promise<string[]> {
  const rows = await reachedConnections("code-thread");
  return rows.map((row) => connectionCapabilityId(row.slug));
}

async function codeTools(live: Pick<Connections, "status">) {
  const [rows, owner] = await Promise.all([
    reachedConnections("code-thread"),
    ownerToolPermissions(),
  ]);
  return usableTools(rows, owner, live);
}

export async function codeToolChoices(
  live: () => Pick<Connections, "status"> = getConnectionManager,
): Promise<ToolChoice[]> {
  return toolChoices(await codeTools(live()));
}

const REPO_SKILLS = [".agents/skills/*/SKILL.md", ".claude/skills/*/SKILL.md"];

async function repoSkills(cwd: string, sandbox: SandboxConnection) {
  const result = await sandbox.exec(
    `cd ${shQuote(cwd)} && for f in ${REPO_SKILLS.join(" ")}; do [ -f "$f" ] && printf '\\0%s\\n' "$f" && head -c 4000 "$f"; done; true`,
    { timeoutMs: 15_000 },
  );
  return result.stdout
    .toString()
    .split("\0")
    .map((chunk) => skillHeading(chunk.slice(chunk.indexOf("\n") + 1)))
    .filter((skill) => skill !== undefined);
}

export async function nativeSkills(cwd: string, sandbox: SandboxConnection | undefined) {
  const shared = (await reachedSkills("code-thread")).map(({ name, description }) => ({
    name,
    description,
  }));
  const repo = sandbox ? await repoSkills(cwd, sandbox) : [];
  const names = new Set(shared.map((skill) => skill.name));
  return [...shared, ...repo.filter((skill) => !names.has(skill.name))];
}
