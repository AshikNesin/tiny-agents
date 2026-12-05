#!/usr/bin/env tsx
import { existsSync, readFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { z } from "zod";

export const AGENTS_BUDGET_BYTES = 2500;

interface AgentText {
  agents: string;
  locked: readonly string[];
  folders: readonly string[];
}

export function agentTextProblems({ agents, locked, folders }: AgentText): string[] {
  const problems: string[] = [];
  const bytes = Buffer.byteLength(agents);
  if (bytes > AGENTS_BUDGET_BYTES) {
    problems.push(
      `AGENTS.md is ${bytes} bytes, over its ${AGENTS_BUDGET_BYTES}-byte budget. Turn the new rule into a lint, type or test whose failure message names the fix, then delete its prose. AGENTS.md keeps only judgment no check can catch.`,
    );
  }
  for (const name of locked) {
    if (!folders.includes(name)) {
      problems.push(
        `skills-lock.json locks "${name}", but neither .agents/skills/${name} nor .claude/skills/${name} exists. Remove the entry, or add the skill.`,
      );
    }
  }
  return problems;
}

const lockSchema = z.object({ skills: z.record(z.string(), z.unknown()) });

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const lock = lockSchema.parse(JSON.parse(readFileSync("skills-lock.json", "utf8")));
  const locked = Object.keys(lock.skills);
  const problems = agentTextProblems({
    agents: readFileSync("AGENTS.md", "utf8"),
    locked,
    folders: locked.filter(
      (name) => existsSync(`.agents/skills/${name}`) || existsSync(`.claude/skills/${name}`),
    ),
  });
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(
    `agent text: AGENTS.md within ${AGENTS_BUDGET_BYTES} bytes, every locked skill present`,
  );
}
