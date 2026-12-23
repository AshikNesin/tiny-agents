import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { belongsTo, type BrowserSession, type SiteLogin } from "@tiny-agents/browser-sdk";
import { app } from "../../../server/app-root";
import {
  needsReseal,
  openJson,
  sealJson,
  type SecretBinding,
} from "../../../server/crypto/secret-box";
import { chromeLogins, db } from "../../../server/db";
import type { CopiedLogin, LoginBody } from "../contract";
import type { Jsonified } from "../../../shared/json";
import { SHARED_BROWSER_PROFILE } from "../../../server/api/live/browser.targets";

const cookieSchema = z.object({
  name: z.string().max(4096),
  value: z.string().max(8192),
  domain: z.string().min(1).max(253),
  path: z.string().startsWith("/").max(4096),
  expires: z.number().positive().optional(),
  httpOnly: z.boolean(),
  secure: z.boolean(),
  sameSite: z.enum(["Strict", "Lax", "None"]).optional(),
});

const contentSchema = z.object({
  cookies: z.array(cookieSchema).max(1000),
  storage: z
    .array(
      z.object({
        origin: z.url({ protocol: /^https?$/ }),
        items: z.record(z.string(), z.string()),
      }),
    )
    .max(50),
});

export const siteSchema = z
  .string()
  .max(253)
  .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, "Name a whole site, like example.com.");

export const loginSchema = contentSchema
  .extend({ key: z.string().min(1).max(100), site: siteSchema, starts: z.boolean() })
  .refine(
    ({ site, cookies, storage }) =>
      cookies.every((cookie) => belongsTo(site, cookie.domain)) &&
      storage.every(({ origin }) => belongsTo(site, new URL(origin).hostname)),
    "A login may only hold what belongs to its site.",
  );

type Content = z.infer<typeof contentSchema>;
type Row = typeof chromeLogins.$inferSelect;

const binding = (site: string): SecretBinding => ({
  purpose: "chrome-login",
  record: site,
  field: "login",
});

const contentOf = (row: Row): Content | undefined =>
  openJson(`the login for ${row.site}`, row.sealed, binding(row.site), contentSchema);

const findLogin = (site: string) =>
  db.query.chromeLogins.findFirst({ where: eq(chromeLogins.site, site) });

const viewOf = (row: Row): Jsonified<CopiedLogin> => ({
  site: row.site,
  copiedAt: row.copiedAt.toISOString(),
});

export async function listLogins(): Promise<Jsonified<CopiedLogin>[]> {
  const rows = await db
    .select()
    .from(chromeLogins)
    .where(isNotNull(chromeLogins.chromeId))
    .orderBy(asc(chromeLogins.site));
  return rows.map(viewOf);
}

function mergedStorage(before: Content["storage"], now: Content["storage"]): Content["storage"] {
  const read = new Set(now.map(({ origin }) => origin));
  return [...before.filter(({ origin }) => !read.has(origin)), ...now];
}

export async function copyLogin(
  chromeId: string,
  { site, starts, cookies, storage }: Omit<LoginBody, "key">,
): Promise<Jsonified<CopiedLogin>> {
  const before = await findLogin(site);
  if (!starts && before?.chromeId !== chromeId) {
    throw Boom.notFound(`The copy of ${site} was removed.`);
  }
  const held = before && !starts ? contentOf(before) : undefined;
  const content = { cookies, storage: mergedStorage(held?.storage ?? [], storage) };
  if (before && held && JSON.stringify(held) === JSON.stringify(content)) return viewOf(before);
  const copied = {
    chromeId,
    sealed: sealJson(content, binding(site)),
    origins: content.storage.map(({ origin }) => origin),
    copiedAt: new Date(Math.max(Date.now(), (before?.copiedAt.getTime() ?? 0) + 1)),
  };
  const [row] = await db
    .insert(chromeLogins)
    .values({ site, ...copied })
    .onConflictDoUpdate({ target: chromeLogins.site, set: copied })
    .returning();
  await applyToOpenBrowser();
  return viewOf(row!);
}

const REMOVED = { chromeId: null, sealed: null };

export async function removeLogin(site: string): Promise<void> {
  const removed = await db
    .update(chromeLogins)
    .set({ ...REMOVED, copiedAt: new Date() })
    .where(eq(chromeLogins.site, site))
    .returning({ id: chromeLogins.id });
  if (removed.length === 0) throw Boom.notFound(`There is no copy of ${site}.`);
  await applyToOpenBrowser();
}

export async function forgetLogin(chromeId: string, site: string): Promise<void> {
  if ((await findLogin(site))?.chromeId === chromeId) await removeLogin(site);
}

export async function removeLoginsOf(chromeId: string): Promise<void> {
  await db.update(chromeLogins).set(REMOVED).where(eq(chromeLogins.chromeId, chromeId));
  await applyToOpenBrowser();
}

async function applyOne(session: BrowserSession, row: Row): Promise<void> {
  const { site } = row;
  if (!row.chromeId) {
    const storage = row.origins.map((origin) => ({ origin, items: {} }));
    await session.replaceLogin?.({ site, cookies: [], storage });
    await db
      .delete(chromeLogins)
      .where(and(eq(chromeLogins.id, row.id), isNull(chromeLogins.chromeId)));
    return;
  }
  const content = contentOf(row);
  if (!content) return;
  const login: SiteLogin = { site, ...content };
  if (row.appliedAt && row.appliedAt >= row.copiedAt) {
    await session.restoreLogin?.(login);
    return;
  }
  await session.replaceLogin?.(login);
  await db.update(chromeLogins).set({ appliedAt: row.copiedAt }).where(eq(chromeLogins.id, row.id));
}

async function applyLogins(session: BrowserSession, restore: boolean): Promise<void> {
  for (const row of await db.select().from(chromeLogins)) {
    const upToDate = row.chromeId && row.appliedAt && row.appliedAt >= row.copiedAt;
    if (upToDate && !restore) continue;
    try {
      await applyOne(session, row);
    } catch (error) {
      logger.warn({ error, site: row.site }, "Could not put a copied login in the bots' browser");
    }
  }
}

function inTurn(work: () => Promise<void>): Promise<void> {
  const state = app().ownChrome;
  state.applying = state.applying.then(work, work);
  return state.applying;
}

export async function prepareWithLogins(profile: string, session: BrowserSession): Promise<void> {
  if (profile === SHARED_BROWSER_PROFILE) await inTurn(() => applyLogins(session, true));
}

async function applyToOpenBrowser(): Promise<void> {
  await inTurn(async () => {
    const open = app().browserSessions?.get({
      profile: SHARED_BROWSER_PROFILE,
      tab: SHARED_BROWSER_PROFILE,
    });
    if (open) await applyLogins(open.session, false);
  });
}

export async function resealLogins(): Promise<number> {
  let resealed = 0;
  for (const row of await db.select().from(chromeLogins)) {
    if (!row.sealed || !needsReseal(row.sealed, "chrome-login")) continue;
    await db
      .update(chromeLogins)
      .set({ sealed: sealJson(contentOf(row), binding(row.site)) })
      .where(eq(chromeLogins.id, row.id));
    resealed += 1;
  }
  return resealed;
}
