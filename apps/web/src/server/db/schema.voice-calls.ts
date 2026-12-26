import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { VoiceCallStatus } from "../../shared/machines/voice-call";
import { bots } from "./schema";
import { id, ms } from "./schema.columns";

export const voiceCalls = sqliteTable(
  "voice_calls",
  {
    id: id(),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").notNull(),
    providerSessionId: text("provider_session_id"),
    status: text("status").$type<VoiceCallStatus>().notNull().default("connecting"),
    startedAt: ms("started_at")
      .notNull()
      .$defaultFn(() => new Date()),
    endedAt: ms("ended_at"),
    activeSeconds: integer("active_seconds").notNull().default(0),
    standbySeconds: integer("standby_seconds").notNull().default(0),
    costUsd: real("cost_usd").notNull().default(0),
    endReason: text("end_reason"),
    transcriptJson: text("transcript_json").notNull().default("[]"),
  },
  (t) => [
    index("voice_calls_status_idx").on(t.status),
    index("voice_calls_started_at_idx").on(t.startedAt),
    index("voice_calls_bot_id_started_at_idx").on(t.botId, t.startedAt),
  ],
);

export type VoiceCallRow = typeof voiceCalls.$inferSelect;
