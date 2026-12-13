import { and, desc, eq } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import { db, skillRevisions, skills, type Skill, type SkillRevisionRow } from "../../db";
import type { SkillRevisionSource } from "../../../shared/api/skills";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

interface Author {
  source: SkillRevisionSource;
  botId?: string | null;
  reason?: string;
}

interface Text {
  description: string;
  body: string;
}

export function recordFirstRevision(tx: Tx, skillId: string, text: Text, author: Author): void {
  tx.insert(skillRevisions)
    .values({ skillId, revision: 1, ...text, ...authorColumns(author) })
    .run();
}

function authorColumns(author: Author) {
  return { source: author.source, botId: author.botId ?? null, reason: author.reason ?? "" };
}

export type ReviseResult =
  | { status: "saved"; skill: Skill }
  | { status: "conflict"; currentRevision: number };

export function reviseSkill(
  skillId: string,
  expectedRevision: number | "any",
  text: Text,
  author: Author,
): ReviseResult {
  return db.transaction((tx) => {
    const current = tx.select().from(skills).where(eq(skills.id, skillId)).get();
    if (!current) throw Boom.notFound("Skill not found");
    if (expectedRevision !== "any" && current.revision !== expectedRevision) {
      return { status: "conflict", currentRevision: current.revision } as const;
    }
    if (current.description === text.description && current.body === text.body) {
      return { status: "saved", skill: current } as const;
    }
    const revision = current.revision + 1;
    const skill = tx
      .update(skills)
      .set({ ...text, revision, updatedAt: new Date() })
      .where(eq(skills.id, skillId))
      .returning()
      .get();
    tx.insert(skillRevisions)
      .values({ skillId, revision, ...text, ...authorColumns(author) })
      .run();
    return { status: "saved", skill } as const;
  });
}

export function restoreSkillRevision(skillId: string, revision: number): Skill {
  const old = db
    .select()
    .from(skillRevisions)
    .where(and(eq(skillRevisions.skillId, skillId), eq(skillRevisions.revision, revision)))
    .get();
  if (!old) throw Boom.notFound("Revision not found");
  const result = reviseSkill(
    skillId,
    "any",
    { description: old.description, body: old.body },
    { source: "restore", reason: `Restored revision ${revision}` },
  );
  if (result.status !== "saved") throw Boom.conflict("Skill changed; try again");
  return result.skill;
}

export function listSkillRevisions(skillId: string, limit = 30): SkillRevisionRow[] {
  return db
    .select()
    .from(skillRevisions)
    .where(eq(skillRevisions.skillId, skillId))
    .orderBy(desc(skillRevisions.revision))
    .limit(limit)
    .all();
}
