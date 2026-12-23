import { botSkills, db, skills } from "../../../server/db";
import { reachBot, reachedSkills } from "../../../server/api/bots/bot-reach";
import type { SkillStore } from "@tiny-agents/agent";
import { conversationOwner } from "../../../server/api/bots/bots.owner";
import { skillFiles } from "./skills.parse";
import { recordFirstRevision, reviseSkill } from "./skills.revisions";

async function assigned(conversationId: number) {
  const owner = await conversationOwner(conversationId);
  if (!owner) return { botId: undefined, skills: [] };
  const bot = await reachBot(owner.bot.id);
  if (!bot) return { botId: undefined, skills: [] };
  return { botId: bot.id, skills: await reachedSkills(bot) };
}

export const skillStore: SkillStore = {
  async list(conversationId) {
    const { skills } = await assigned(conversationId);
    return skills.map(({ name, description }) => ({ name, description }));
  },

  async get(conversationId, name) {
    const skill = (await assigned(conversationId)).skills.find((s) => s.name === name);
    if (!skill) return undefined;
    return {
      name: skill.name,
      description: skill.description,
      body: skill.body,
      files: skillFiles(skill.files).map((file) => file.path),
      revision: skill.revision,
    };
  },

  async readFile(conversationId, name, path) {
    const skill = (await assigned(conversationId)).skills.find((s) => s.name === name);
    return skill ? skillFiles(skill.files).find((file) => file.path === path)?.content : undefined;
  },

  async save(conversationId, input) {
    const { botId, skills: own } = await assigned(conversationId);
    if (!botId) throw new Error("Only a bot can save skills.");
    const mine = own.find((skill) => skill.name === input.name);
    const text = { description: input.description, body: input.body };
    if (mine) {
      if (input.revision === undefined) {
        throw new Error(
          `Skill "${input.name}" already exists. Call load_skill("${input.name}") first, then pass the revision it shows.`,
        );
      }
      const result = reviseSkill(mine.id, input.revision, text, { source: "tool", botId });
      if (result.status === "conflict") {
        throw new Error(
          `Skill "${input.name}" changed since you loaded it. Call load_skill("${input.name}") again and redo your change on top of the current text.`,
        );
      }
      return { created: false, revision: result.skill.revision };
    }
    const created = db.transaction((tx) => {
      const skill = tx
        .insert(skills)
        .values({ name: input.name, ...text, source: "bot", allBots: false })
        .onConflictDoNothing({ target: skills.name })
        .returning({ id: skills.id })
        .get();
      if (!skill) return undefined;
      recordFirstRevision(tx, skill.id, text, { source: "tool", botId });
      tx.insert(botSkills)
        .values({ botId, skillId: skill.id })
        .onConflictDoNothing({ target: [botSkills.botId, botSkills.skillId] })
        .run();
      return skill;
    });
    if (!created) {
      throw new Error(
        `A skill named "${input.name}" already exists and is not assigned to you. Pick another name, or ask the owner to assign it.`,
      );
    }
    return { created: true, revision: 1 };
  },
};
