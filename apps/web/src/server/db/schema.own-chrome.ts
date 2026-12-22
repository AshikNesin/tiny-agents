import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { users } from "@groot/core/database/schema";
import { createdAt, id, ms } from "./schema.columns";

export const ownChromes = sqliteTable("own_chromes", {
  id: id(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  lastSeenAt: ms("last_seen_at"),
  createdAt: createdAt(),
});

export const chromeLogins = sqliteTable("chrome_logins", {
  id: id(),
  site: text("site").notNull().unique(),
  chromeId: text("chrome_id").references(() => ownChromes.id, { onDelete: "set null" }),
  sealed: text("sealed"),
  origins: text("origins", { mode: "json" }).$type<string[]>().notNull(),
  copiedAt: ms("copied_at").notNull(),
  appliedAt: ms("applied_at"),
});
