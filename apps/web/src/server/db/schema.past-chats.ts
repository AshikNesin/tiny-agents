import { index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { bots } from "./schema";

export const chatLog = sqliteTable(
  "chat_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").notNull(),
    messageId: text("message_id").notNull(),
    role: text("role").$type<"user" | "assistant">().notNull(),
    text: text("text").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    unique("chat_log_conversation_message_unique").on(t.conversationId, t.messageId),
    index("chat_log_conversation_created_idx").on(t.conversationId, t.createdAt),
    index("chat_log_bot_id_idx").on(t.botId),
  ],
);
