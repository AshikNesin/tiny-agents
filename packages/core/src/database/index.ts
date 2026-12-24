import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";

// biome-ignore lint/suspicious/noExplicitAny: driver result types differ between sync and async drivers
type AnySqliteDatabase = BaseSQLiteDatabase<"sync" | "async", any, Record<string, never>>;

type Uncallable<Fix extends string> = Record<never, Fix>;

export interface Database extends Omit<AnySqliteDatabase, "transaction"> {
  transaction: Uncallable<"D1 has no transactions. Use one statement with RETURNING, a compare-and-set update (WHERE on the expected old value), or an idempotent retry. An app that runs only on Node calls nodeDb() from @groot/core/database/node.">;
}

export let db: Database;

export function setDb(instance: Database): void {
  db = instance;
}

export * from "./schema";
