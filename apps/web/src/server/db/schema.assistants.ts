import { relations } from "drizzle-orm";
import { index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { users } from "@groot/core/database/schema";
import { bool, createdAt, id, ms } from "./schema.columns";
import { bots } from "./schema";

export const assistants = sqliteTable(
  "assistants",
  {
    id: id(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    botId: text("bot_id").references(() => bots.id, { onDelete: "set null" }),
    conversationId: text("conversation_id"),
    lastCallAt: ms("last_call_at"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("assistants_user_client_unique").on(t.userId, t.clientId),
    index("assistants_conversation_id_idx").on(t.conversationId),
  ],
);

export const assistantCalls = sqliteTable(
  "assistant_calls",
  {
    id: id(),
    assistantId: text("assistant_id")
      .notNull()
      .references(() => assistants.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    failed: bool("failed").notNull().default(false),
    durationMs: integer("duration_ms").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("assistant_calls_assistant_created_idx").on(t.assistantId, t.createdAt)],
);

export const assistantsRelations = relations(assistants, ({ one }) => ({
  bot: one(bots, { fields: [assistants.botId], references: [bots.id] }),
}));
