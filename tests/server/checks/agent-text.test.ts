import { describe, expect, it } from "vite-plus/test";
import { AGENTS_BUDGET_BYTES, agentTextProblems } from "../../../scripts/check-agent-text";

const small = "# tiny-agents\n\nUse pnpm.\n";

describe("agent text budget", () => {
  it("passes a root file inside the budget whose locked skills all have folders", () => {
    expect(
      agentTextProblems({ agents: small, locked: ["grilling"], folders: ["grilling"] }),
    ).toEqual([]);
  });

  it("fails a root file over the budget and says how to shrink it", () => {
    const agents = "x".repeat(AGENTS_BUDGET_BYTES + 1);
    expect(agentTextProblems({ agents, locked: [], folders: [] })).toEqual([
      `AGENTS.md is ${AGENTS_BUDGET_BYTES + 1} bytes, over its ${AGENTS_BUDGET_BYTES}-byte budget. Turn the new rule into a lint, type or test whose failure message names the fix, then delete its prose. AGENTS.md keeps only judgment no check can catch.`,
    ]);
  });

  it("fails a skills-lock entry with no skill folder", () => {
    expect(agentTextProblems({ agents: small, locked: ["node"], folders: [] })).toEqual([
      'skills-lock.json locks "node", but neither .agents/skills/node nor .claude/skills/node exists. Remove the entry, or add the skill.',
    ]);
  });
});
