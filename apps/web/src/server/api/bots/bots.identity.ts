import { eq } from "drizzle-orm";
import { Boom, type HttpError } from "@groot/core/errors";
import { bots, db } from "../../db";

interface NamedBot {
  id: string;
  name: string;
}

function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

function namedBots(): Promise<NamedBot[]> {
  return db.select({ id: bots.id, name: bots.name }).from(bots);
}

export async function assertBotNameFree(name: string, selfId?: string): Promise<void> {
  const key = nameKey(name);
  const taken = (await namedBots()).find((row) => row.id !== selfId && nameKey(row.name) === key);
  if (taken) throw Boom.conflict(`A bot named "${taken.name}" already exists`);
}

export async function freeBotName(base: string): Promise<string> {
  const taken = new Set((await namedBots()).map((row) => nameKey(row.name)));
  const candidates = [base, `${base} project`];
  for (let n = 2; n <= 20; n += 1) candidates.push(`${base} project ${n}`);
  return candidates.find((name) => !taken.has(nameKey(name))) ?? `${base} ${Date.now()}`;
}

export async function botByName(name: string): Promise<NamedBot | undefined> {
  const rows = await namedBots();
  const key = nameKey(name);
  return rows.find((row) => row.name === name) ?? rows.find((row) => nameKey(row.name) === key);
}

export async function requireBot(
  id: string,
  missing: () => HttpError = () => Boom.notFound("Bot not found"),
): Promise<string> {
  const bot = await db.query.bots.findFirst({ where: eq(bots.id, id), columns: { id: true } });
  if (!bot) throw missing();
  return bot.id;
}
