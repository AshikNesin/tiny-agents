import dayjs from "dayjs";
import { eq, lt, lte, gt, and, or, isNull, isNotNull, sql } from "drizzle-orm";
import { db, kv as kvTable } from "../database";

export interface KvStore {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set<T = unknown>(key: string, value: T, ttlMs?: number): Promise<void>;
  add<T = unknown>(key: string, value: T, ttlMs?: number): Promise<boolean>;
  update<T extends NonNullable<unknown> | null>(
    key: string,
    change: (current: T | undefined) => T extends PromiseLike<unknown> ? never : T,
    ttlMs?: number,
  ): Promise<T>;
  /**
   * @deprecated The answer can be out of date by the next line. Decide with
   * `take` (use once), `add` (write if free) or `claim` (once per interval),
   * and read with `get`.
   */
  has(key: string): Promise<boolean>;
  delete(key: string): Promise<boolean>;
  take<T = unknown>(key: string): Promise<T | undefined>;
  claim(key: string, intervalMs: number): Promise<boolean>;
  list<T = unknown>(prefix?: string): Promise<Array<{ key: string; value: T }>>;
  clear(prefix?: string): Promise<number>;
}

function keyStartsWith(prefix: string) {
  return sql`substr(${kvTable.key}, 1, length(${prefix})) = ${prefix}`;
}

export function createKvStore(namespace = ""): KvStore {
  const full = (key: string) => `${namespace}${key}`;

  return {
    async get<T>(key: string): Promise<T | undefined> {
      const [row] = await db
        .select()
        .from(kvTable)
        .where(eq(kvTable.key, full(key)))
        .limit(1);
      if (!row) return undefined;
      if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
        await db
          .delete(kvTable)
          .where(and(eq(kvTable.key, full(key)), eq(kvTable.expiresAt, row.expiresAt)));
        return undefined;
      }
      return JSON.parse(row.value) as T;
    },

    async set<T>(key: string, value: T, ttlMs?: number): Promise<void> {
      const expiresAt = ttlMs ? dayjs().add(ttlMs, "millisecond").toDate() : null;
      const encoded = JSON.stringify(value);
      await db
        .insert(kvTable)
        .values({ key: full(key), value: encoded, expiresAt })
        .onConflictDoUpdate({ target: kvTable.key, set: { value: encoded, expiresAt } });
    },

    async add<T>(key: string, value: T, ttlMs?: number): Promise<boolean> {
      const expiresAt = ttlMs ? dayjs().add(ttlMs, "millisecond").toDate() : null;
      const encoded = JSON.stringify(value);
      const written = await db
        .insert(kvTable)
        .values({ key: full(key), value: encoded, expiresAt })
        .onConflictDoUpdate({
          target: kvTable.key,
          set: { value: encoded, expiresAt },
          setWhere: and(isNotNull(kvTable.expiresAt), lte(kvTable.expiresAt, new Date())),
        })
        .returning({ key: kvTable.key });
      return written.length > 0;
    },

    async update<T extends NonNullable<unknown> | null>(
      key: string,
      change: (current: T | undefined) => T,
      ttlMs?: number,
    ): Promise<T> {
      for (;;) {
        const [row] = await db
          .select()
          .from(kvTable)
          .where(eq(kvTable.key, full(key)))
          .limit(1);
        const live = row && !(row.expiresAt && row.expiresAt.getTime() <= Date.now());
        const next = change(live ? (JSON.parse(row.value) as T) : undefined);
        const isPromise = typeof (next as { then?: unknown } | null)?.then === "function";
        const value = isPromise ? undefined : JSON.stringify(next);
        if (value === undefined) {
          throw new TypeError(
            `kv.update("${full(key)}"): change() returned ${isPromise ? "a promise" : typeof next}, which cannot be stored. Return the new value, or call delete(key) to remove the entry.`,
          );
        }
        const expiresAt = ttlMs ? dayjs().add(ttlMs, "millisecond").toDate() : null;
        const written = row
          ? await db
              .update(kvTable)
              .set({ value, expiresAt })
              .where(
                and(
                  eq(kvTable.key, full(key)),
                  eq(kvTable.value, row.value),
                  row.expiresAt ? eq(kvTable.expiresAt, row.expiresAt) : isNull(kvTable.expiresAt),
                ),
              )
              .returning({ key: kvTable.key })
          : await db
              .insert(kvTable)
              .values({ key: full(key), value, expiresAt })
              .onConflictDoNothing()
              .returning({ key: kvTable.key });
        if (written.length > 0) return next;
      }
    },

    async has(key: string): Promise<boolean> {
      return (await this.get(key)) !== undefined;
    },

    async delete(key: string): Promise<boolean> {
      const deleted = await db
        .delete(kvTable)
        .where(eq(kvTable.key, full(key)))
        .returning();
      return deleted.length > 0;
    },

    async take<T>(key: string): Promise<T | undefined> {
      const [row] = await db
        .delete(kvTable)
        .where(
          and(
            eq(kvTable.key, full(key)),
            or(isNull(kvTable.expiresAt), gt(kvTable.expiresAt, new Date())),
          ),
        )
        .returning({ value: kvTable.value });
      return row ? (JSON.parse(row.value) as T) : undefined;
    },

    async claim(key: string, intervalMs: number): Promise<boolean> {
      const now = dayjs();
      const nowMs = now.valueOf();
      const value = JSON.stringify(nowMs);
      const expiresAt = now.add(intervalMs, "millisecond").toDate();
      const claimed = await db
        .insert(kvTable)
        .values({ key: full(key), value, expiresAt })
        .onConflictDoUpdate({
          target: kvTable.key,
          set: { value, expiresAt },
          setWhere: sql`CAST(${kvTable.value} AS INTEGER) <= ${nowMs - intervalMs}`,
        })
        .returning({ key: kvTable.key });
      return claimed.length > 0;
    },

    async list<T>(prefix = ""): Promise<Array<{ key: string; value: T }>> {
      const rows = await db
        .select()
        .from(kvTable)
        .where(keyStartsWith(full(prefix)));
      const now = Date.now();
      return rows
        .filter((row) => !row.expiresAt || row.expiresAt.getTime() > now)
        .map((row) => ({
          key: row.key.slice(namespace.length),
          value: JSON.parse(row.value) as T,
        }));
    },

    async clear(prefix = ""): Promise<number> {
      const deleted = await db
        .delete(kvTable)
        .where(keyStartsWith(full(prefix)))
        .returning();
      return deleted.length;
    },
  };
}

export const kv: KvStore = createKvStore();

export const createNamespaceKv = (namespace: string): KvStore => createKvStore(`${namespace}:`);

export async function purgeExpiredKv(): Promise<number> {
  const deleted = await db
    .delete(kvTable)
    .where(and(isNotNull(kvTable.expiresAt), lt(kvTable.expiresAt, new Date())))
    .returning();
  return deleted.length;
}
