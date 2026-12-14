import { relations } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";
import { timestamps, users } from "@groot/core/database/schema";
import type { ExtractStatus } from "../../shared/machines/extraction";
import type { MemoryStatus } from "../../shared/machines/memory";
import type { PushSubscriptionStatus } from "../../shared/machines/push-subscription";
import type { RoutineRunStatus } from "../../shared/machines/routine-run";
import type { TaskStatus } from "../../shared/machines/task";
import type { RoutineAction, RoutineTrigger } from "../../shared/api/routines";
import type { Autonomy } from "../../shared/autonomy";
import type { CheckinOutcome, SelfStartKind } from "../../shared/checkin";
import type { CodeEngine, TaskOrigin } from "../../shared/task-state";

import { bool, createdAt, id, ms } from "./schema.columns";
import { codeProjects } from "./schema.code";

export * from "./schema.code";
export * from "./schema.artifacts";
export * from "./schema.past-chats";
export * from "./schema.assistants";

export const tasks = sqliteTable(
  "tasks",
  {
    id: id(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").$type<TaskStatus>().notNull().default("todo"),
    priority: text("priority").notNull().default("medium"),
    dueAt: ms("due_at"),
    completedAt: ms("completed_at"),
    sourceKey: text("source_key").unique(),
    botId: text("bot_id").references((): AnySQLiteColumn => bots.id, { onDelete: "set null" }),
    conversationId: text("conversation_id").unique(),
    origin: text("origin").$type<TaskOrigin>().notNull().default("you"),
    result: text("result"),
    trouble: text("trouble"),
    waitingFor: text("waiting_for"),
    dismissedAt: ms("dismissed_at"),
    dismissReason: text("dismiss_reason"),
    followedUpAt: ms("followed_up_at"),
    closeProposed: bool("close_proposed").notNull().default(false),
    held: bool("held").notNull().default(false),
    rank: integer("rank").notNull().default(0),
    codeEngine: text("code_engine").$type<CodeEngine>().notNull().default("auto"),
    hookTokenHash: text("hook_token_hash").unique(),
    hookMadeAt: ms("hook_made_at"),
    ...timestamps,
  },
  (t) => [index("tasks_status_due_at_idx").on(t.status, t.dueAt)],
);

export const bots = sqliteTable("bots", {
  id: id(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  systemPrompt: text("system_prompt").notNull().default(""),
  modelId: text("model_ref").references((): AnySQLiteColumn => models.id, {
    onDelete: "restrict",
  }),
  conversationId: text("conversation_id").notNull().unique(),
  chatStartedAt: ms("chat_started_at")
    .notNull()
    .$defaultFn(() => new Date()),
  lastReadAt: ms("last_read_at"),
  lastActivityAt: ms("last_activity_at")
    .notNull()
    .$defaultFn(() => new Date()),
  lastMessagePreview: text("last_message_preview"),
  toolPermissions: text("tool_permissions").notNull().default("{}"),
  memoryEnabled: bool("memory_enabled").notNull().default(true),
  autoReview: bool("auto_review").notNull().default(false),
  yoloByDefault: bool("yolo_by_default").notNull().default(false),
  autonomy: text("autonomy").$type<Autonomy>().notNull().default("prepare"),
  home: bool("home").notNull().default(false),
  memoryCapturedThrough: ms("memory_captured_through"),
  memoryTidiedAt: ms("memory_tidied_at"),
  pinnedAt: ms("pinned_at"),
  browserProfile: text("browser_profile").$type<"shared" | "own">().notNull().default("shared"),
  projectId: text("project_id")
    .unique()
    .references((): AnySQLiteColumn => codeProjects.id, { onDelete: "set null" }),
  ...timestamps,
});

export const botReleases = sqliteTable(
  "bot_releases",
  {
    botId: text("bot_id").notNull(),
    resource: text("resource").notNull(),
    captured: text("captured").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.botId, t.resource] })],
);

export const botCheckins = sqliteTable("bot_checkins", {
  botId: text("bot_id")
    .primaryKey()
    .references(() => bots.id, { onDelete: "cascade" }),
  digest: text("digest").notNull(),
  outcome: text("outcome").$type<CheckinOutcome>().notNull(),
  quiet: integer("quiet").notNull().default(0),
  checkedAt: ms("checked_at").notNull(),
});

export const botSelfStarts = sqliteTable(
  "bot_self_starts",
  {
    id: id(),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    kind: text("kind").$type<SelfStartKind>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("bot_self_starts_created_at_idx").on(t.createdAt)],
);

export const botChats = sqliteTable(
  "bot_chats",
  {
    id: id(),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").notNull().unique(),
    startedAt: ms("started_at").notNull(),
    endedAt: ms("ended_at").notNull(),
    title: text("title"),
    lastMessagePreview: text("last_message_preview"),
    messageCount: integer("message_count").notNull().default(0),
  },
  (t) => [index("bot_chats_bot_id_ended_at_idx").on(t.botId, t.endedAt)],
);

export const skills = sqliteTable("skills", {
  id: id(),
  name: text("name").notNull().unique(),
  description: text("description").notNull(),
  body: text("body").notNull(),
  files: text("files").notNull().default("[]"),
  source: text("source").notNull().default("manual"),
  sourceUrl: text("source_url"),
  allBots: bool("all_bots").notNull().default(true),
  revision: integer("revision").notNull().default(1),
  ...timestamps,
});

export const skillRevisions = sqliteTable(
  "skill_revisions",
  {
    id: id(),
    skillId: text("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    source: text("source").notNull(),
    botId: text("bot_id"),
    reason: text("reason").notNull().default(""),
    description: text("description").notNull(),
    body: text("body").notNull(),
    createdAt: ms("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("skill_revisions_skill_id_revision_idx").on(t.skillId, t.revision)],
);

export const botMessages = sqliteTable(
  "bot_messages",
  {
    id: id(),
    fromBotId: text("from_bot_id").references(() => bots.id, { onDelete: "cascade" }),
    toBotId: text("to_bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id"),
    ownConversation: bool("own_conversation").notNull().default(false),
    replyToBotId: text("reply_to_bot_id").references(() => bots.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    requestId: text("request_id").notNull().unique(),
    sourceKey: text("source_key").unique(),
    text: text("text").notNull(),
    deliveredAt: ms("delivered_at"),
    answeredAt: ms("answered_at"),
    answerReplyAt: ms("answer_reply_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("bot_messages_to_bot_id_answered_at_idx").on(t.toBotId, t.answeredAt),
    index("bot_messages_reply_to_bot_id_answered_at_idx").on(t.replyToBotId, t.answeredAt),
  ],
);

export const botSkills = sqliteTable(
  "bot_skills",
  {
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    skillId: text("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    enabled: bool("enabled").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.botId, t.skillId] }),
    index("bot_skills_skill_id_idx").on(t.skillId),
  ],
);

export const connections = sqliteTable("connections", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  url: text("url").notNull(),
  transport: text("transport").notNull().default("streamable-http"),
  authType: text("auth_type").notNull().default("none"),
  headerName: text("header_name"),
  secretEnc: text("secret_enc"),
  oauthEnc: text("oauth_enc"),
  toolsCache: text("tools_cache").notNull().default("[]"),
  disabledTools: text("disabled_tools").notNull().default("[]"),
  secretRef: text("secret_ref"),
  secretItemId: text("secret_item_id"),
  allBots: bool("all_bots").notNull().default(true),
  ...timestamps,
});

export const botConnections = sqliteTable(
  "bot_connections",
  {
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    enabled: bool("enabled").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.botId, t.connectionId] }),
    index("bot_connections_connection_id_idx").on(t.connectionId),
  ],
);

export const vaultItems = sqliteTable("vault_items", {
  id: id(),
  handle: text("handle").notNull().unique(),
  kind: text("kind").notNull(),
  backend: text("backend").notNull(),
  audience: text("audience").notNull().default("bots"),
  externalId: text("external_id").notNull(),
  field: text("field"),
  label: text("label").notNull(),
  username: text("username"),
  originsJson: text("origins_json").notNull().default("[]"),
  hostsJson: text("hosts_json").notNull().default("[]"),
  injectJson: text("inject_json"),
  toolsJson: text("tools_json").notNull().default("[]"),
  botsJson: text("bots_json"),
  approval: text("approval").notNull().default("per_conversation"),
  allowUnattended: bool("allow_unattended").notNull().default(false),
  whenToUse: text("when_to_use"),
  cardMetaJson: text("card_meta_json"),
  hasTotp: bool("has_totp").notNull().default(false),
  disabled: bool("disabled").notNull().default(false),
  lastUsedAt: ms("last_used_at"),
  lastUsedBy: text("last_used_by"),
  ...timestamps,
});

export const vaultValues = sqliteTable("vault_values", {
  id: text("id").primaryKey(),
  sealed: text("sealed").notNull(),
  policy: text("policy").notNull().default(""),
  ...timestamps,
});

export const providers = sqliteTable("providers", {
  id: id(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  baseUrl: text("base_url"),
  credentialItemId: text("credential_item_id").references(() => vaultItems.id, {
    onDelete: "restrict",
  }),
  credentialHint: text("credential_hint"),
  viaProviderId: text("via_provider_id").references((): AnySQLiteColumn => providers.id, {
    onDelete: "restrict",
  }),
  settingsJson: text("settings_json").notNull().default("{}"),
  discovery: text("discovery").notNull().default("auto"),
  allowPrivateNetwork: bool("allow_private_network").notNull().default(false),
  enabled: bool("enabled").notNull().default(true),
  status: text("status").notNull().default("unchecked"),
  statusDetail: text("status_detail"),
  checkedAt: ms("checked_at"),
  version: integer("version").notNull().default(1),
  ...timestamps,
});

export const models = sqliteTable(
  "models",
  {
    id: id(),
    providerId: text("provider_id")
      .notNull()
      .references(() => providers.id, { onDelete: "cascade" }),
    upstreamId: text("upstream_id").notNull(),
    name: text("name").notNull(),
    type: text("type").notNull().default("chat"),
    source: text("source").notNull(),
    enabled: bool("enabled").notNull().default(true),
    contextWindow: integer("context_window").notNull(),
    maxOutputTokens: integer("max_output_tokens").notNull(),
    imageInput: bool("image_input").notNull(),
    reasoning: bool("reasoning").notNull(),
    overridesJson: text("overrides_json").notNull().default("{}"),
    compatJson: text("compat_json"),
    missingSince: ms("missing_since"),
    ...timestamps,
  },
  (t) => [uniqueIndex("models_provider_upstream_idx").on(t.providerId, t.upstreamId)],
);

export const modelRoles = sqliteTable("model_roles", {
  role: text("role").primaryKey(),
  modelId: text("model_id")
    .notNull()
    .references(() => models.id, { onDelete: "restrict" }),
  ...timestamps,
});

export const vaultAuditEvents = sqliteTable(
  "vault_audit_events",
  {
    id: id(),
    at: ms("at")
      .notNull()
      .$defaultFn(() => new Date()),
    itemId: text("item_id").references(() => vaultItems.id, { onDelete: "set null" }),
    handle: text("handle").notNull(),
    botId: text("bot_id"),
    conversationId: integer("conversation_id"),
    taskId: integer("task_id"),
    tool: text("tool").notNull(),
    target: text("target").notNull(),
    outcome: text("outcome").notNull(),
    reason: text("reason"),
    unattended: bool("unattended").notNull().default(false),
  },
  (t) => [
    index("vault_audit_events_item_id_at_idx").on(t.itemId, t.at),
    index("vault_audit_events_at_idx").on(t.at),
  ],
);

export const uploads = sqliteTable("uploads", {
  id: id(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  width: integer("width"),
  height: integer("height"),
  modelKey: text("model_key"),
  storageKey: text("storage_key").notNull().unique(),
  uploadedBy: integer("uploaded_by"),
  botId: text("bot_id"),
  createdAt: createdAt(),
  sha256: text("sha256"),
  extractStatus: text("extract_status").$type<ExtractStatus>().notNull().default("none"),
  extractError: text("extract_error"),
  extractMeta: text("extract_meta"),
  extractedAt: ms("extracted_at"),
});

export const routines = sqliteTable(
  "routines",
  {
    id: id(),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prompt: text("prompt").notNull(),
    action: text("action").$type<RoutineAction>().notNull().default("ask"),
    request: text("request"),
    schedule: text("schedule", { mode: "json" }).$type<unknown>().notNull(),
    tz: text("tz"),
    ends: text("ends", { mode: "json" }).$type<unknown>(),
    runCount: integer("run_count").notNull().default(0),
    check: text("check", { mode: "json" }).$type<unknown>(),
    checkState: text("check_state", { mode: "json" }).$type<unknown>(),
    tools: text("tools", { mode: "json" }).$type<string[]>(),
    model: text("model"),
    enabled: bool("enabled").notNull().default(true),
    nextRunAt: ms("next_run_at"),
    sourceKey: text("source_key").unique(),
    blockedStreak: integer("blocked_streak").notNull().default(0),
    pausedReason: text("paused_reason"),
    hookTokenHash: text("hook_token_hash").unique(),
    hookSecretEnc: text("hook_secret_enc"),
    progress: text("progress"),
    ...timestamps,
  },
  (t) => [index("routines_enabled_next_run_at_idx").on(t.enabled, t.nextRunAt)],
);

export const memories = sqliteTable(
  "memories",
  {
    id: id(),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    category: text("category").notNull(),
    status: text("status").$type<MemoryStatus>().notNull().default("active"),
    source: text("source").notNull().default("capture"),
    until: ms("until"),
    conversationId: text("conversation_id"),
    supersededById: text("superseded_by_id"),
    supersededAt: ms("superseded_at"),
    ...timestamps,
  },
  (t) => [index("memories_bot_id_status_category_idx").on(t.botId, t.status, t.category)],
);

export const memoryPages = sqliteTable(
  "memory_pages",
  {
    id: id(),
    scope: text("scope").notNull(),
    scopeKey: text("scope_key").notNull(),
    botId: text("bot_id").references(() => bots.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    summary: text("summary").notNull().default(""),
    content: text("content").notNull().default(""),
    revision: integer("revision").notNull().default(1),
    lastSource: text("last_source").notNull().default("user"),
    lastConversationId: text("last_conversation_id"),
    deletedAt: ms("deleted_at"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("memory_pages_scope_key_path_unique").on(t.scopeKey, t.path),
    index("memory_pages_bot_id_deleted_idx").on(t.botId, t.deletedAt),
  ],
);

export const memoryRevisions = sqliteTable(
  "memory_revisions",
  {
    id: id(),
    pageId: text("page_id")
      .notNull()
      .references(() => memoryPages.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    source: text("source").notNull(),
    reason: text("reason").notNull().default(""),
    previousContent: text("previous_content").notNull().default(""),
    content: text("content").notNull().default(""),
    previousSummary: text("previous_summary").notNull().default(""),
    summary: text("summary").notNull().default(""),
    conversationId: text("conversation_id"),
    createdAt: ms("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("memory_revisions_page_id_revision_idx").on(t.pageId, t.revision)],
);

export const promptRevisions = sqliteTable(
  "prompt_revisions",
  {
    id: id(),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    prompt: text("prompt").notNull(),
    source: text("source").notNull(),
    ...timestamps,
  },
  (t) => [index("prompt_revisions_bot_id_created_at_idx").on(t.botId, t.createdAt)],
);

export const routineRuns = sqliteTable(
  "routine_runs",
  {
    id: id(),
    routineId: text("routine_id")
      .notNull()
      .references(() => routines.id, { onDelete: "cascade" }),
    scheduledFor: ms("scheduled_for").notNull(),
    status: text("status").$type<RoutineRunStatus>().notNull(),
    trigger: text("trigger").$type<RoutineTrigger>().notNull().default("schedule"),
    requestId: text("request_id").notNull().unique(),
    startedAt: ms("started_at"),
    finishedAt: ms("finished_at"),
    output: text("output"),
    error: text("error"),
    conversationId: text("conversation_id"),
    tokens: integer("tokens"),
    checkState: text("check_state", { mode: "json" }).$type<unknown>(),
  },
  (t) => [
    unique("routine_runs_routine_id_scheduled_for_unique").on(t.routineId, t.scheduledFor),
    index("routine_runs_status_idx").on(t.status),
    index("routine_runs_conversation_id_idx").on(t.conversationId),
  ],
);

export const routineEvents = sqliteTable(
  "routine_events",
  {
    id: id(),
    routineId: text("routine_id")
      .notNull()
      .references(() => routines.id, { onDelete: "cascade" }),
    deliveryId: text("delivery_id").notNull(),
    payload: text("payload").notNull(),
    receivedAt: ms("received_at").notNull(),
    runId: text("run_id"),
  },
  (t) => [
    unique("routine_events_routine_id_delivery_id_unique").on(t.routineId, t.deliveryId),
    index("routine_events_routine_id_run_id_idx").on(t.routineId, t.runId),
  ],
);

export const guests = sqliteTable("guests", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
});

export const botGuests = sqliteTable(
  "bot_guests",
  {
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastReadAt: ms("last_read_at"),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.botId, t.userId] }),
    index("bot_guests_user_id_idx").on(t.userId),
  ],
);

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: id(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    distributor: text("distributor").$type<"fcm" | "unifiedpush" | "browser">().notNull(),
    label: text("label").notNull().default(""),
    appVersion: text("app_version"),
    status: text("status").$type<PushSubscriptionStatus>().notNull().default("active"),
    failureCount: integer("failure_count").notNull().default(0),
    lastError: text("last_error"),
    lastSuccessAt: ms("last_success_at"),
    createdAt: createdAt(),
    lastSeenAt: ms("last_seen_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("push_subscriptions_user_id_idx").on(t.userId)],
);

export const llmCalls = sqliteTable(
  "llm_calls",
  {
    id: id(),
    purpose: text("purpose").notNull(),
    botId: text("bot_id").references(() => bots.id, { onDelete: "cascade" }),
    modelId: text("model_id"),
    provider: text("provider"),
    model: text("model"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    costUsd: real("cost_usd").notNull().default(0),
    durationMs: integer("duration_ms"),
    outcome: text("outcome").$type<"ok" | "error" | "timeout" | "aborted">().notNull(),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [index("llm_calls_created_at_idx").on(t.createdAt)],
);

export * from "@groot/core/notification/notification.schema";

export const tasksRelations = relations(tasks, ({ one }) => ({
  bot: one(bots, { fields: [tasks.botId], references: [bots.id] }),
}));

export const botsRelations = relations(bots, ({ many }) => ({
  skills: many(botSkills),
  connections: many(botConnections),
  messagesFrom: many(botMessages, { relationName: "messagesFrom" }),
  messagesTo: many(botMessages, { relationName: "messagesTo" }),
  answersFor: many(botMessages, { relationName: "answersFor" }),
  routines: many(routines),
  memories: many(memories),
  pastChats: many(botChats),
  guests: many(botGuests),
}));

export const botGuestsRelations = relations(botGuests, ({ one }) => ({
  bot: one(bots, { fields: [botGuests.botId], references: [bots.id] }),
  user: one(users, { fields: [botGuests.userId], references: [users.id] }),
}));

export const botChatsRelations = relations(botChats, ({ one }) => ({
  bot: one(bots, { fields: [botChats.botId], references: [bots.id] }),
}));

export const skillsRelations = relations(skills, ({ many }) => ({
  bots: many(botSkills),
}));

export const botSkillsRelations = relations(botSkills, ({ one }) => ({
  bot: one(bots, { fields: [botSkills.botId], references: [bots.id] }),
  skill: one(skills, { fields: [botSkills.skillId], references: [skills.id] }),
}));

export const connectionsRelations = relations(connections, ({ many }) => ({
  bots: many(botConnections),
}));

export const botConnectionsRelations = relations(botConnections, ({ one }) => ({
  bot: one(bots, { fields: [botConnections.botId], references: [bots.id] }),
  connection: one(connections, {
    fields: [botConnections.connectionId],
    references: [connections.id],
  }),
}));

export const botMessagesRelations = relations(botMessages, ({ one }) => ({
  bot: one(bots, {
    fields: [botMessages.fromBotId],
    references: [bots.id],
    relationName: "messagesFrom",
  }),
  to: one(bots, {
    fields: [botMessages.toBotId],
    references: [bots.id],
    relationName: "messagesTo",
  }),
  replyTo: one(bots, {
    fields: [botMessages.replyToBotId],
    references: [bots.id],
    relationName: "answersFor",
  }),
}));

export const vaultItemsRelations = relations(vaultItems, ({ many }) => ({
  events: many(vaultAuditEvents),
}));

export const vaultAuditEventsRelations = relations(vaultAuditEvents, ({ one }) => ({
  item: one(vaultItems, { fields: [vaultAuditEvents.itemId], references: [vaultItems.id] }),
}));

export const routinesRelations = relations(routines, ({ one, many }) => ({
  bot: one(bots, { fields: [routines.botId], references: [bots.id] }),
  runs: many(routineRuns),
}));

export const llmCallsRelations = relations(llmCalls, ({ one }) => ({
  bot: one(bots, { fields: [llmCalls.botId], references: [bots.id] }),
}));

export const routineRunsRelations = relations(routineRuns, ({ one }) => ({
  routine: one(routines, { fields: [routineRuns.routineId], references: [routines.id] }),
}));

export const memoriesRelations = relations(memories, ({ one, many }) => ({
  bot: one(bots, { fields: [memories.botId], references: [bots.id] }),
  supersededBy: one(memories, {
    fields: [memories.supersededById],
    references: [memories.id],
    relationName: "supersession",
  }),
  superseding: many(memories, { relationName: "supersession" }),
}));

export const memoryPagesRelations = relations(memoryPages, ({ one, many }) => ({
  bot: one(bots, { fields: [memoryPages.botId], references: [bots.id] }),
  revisions: many(memoryRevisions),
}));

export const memoryRevisionsRelations = relations(memoryRevisions, ({ one }) => ({
  page: one(memoryPages, { fields: [memoryRevisions.pageId], references: [memoryPages.id] }),
}));

export type Task = typeof tasks.$inferSelect;
export type Bot = typeof bots.$inferSelect;
export type BotChat = typeof botChats.$inferSelect;
export type Skill = typeof skills.$inferSelect;
export type BotMessage = typeof botMessages.$inferSelect;
export type BotSkill = typeof botSkills.$inferSelect;
export type Connection = typeof connections.$inferSelect;
export type BotConnection = typeof botConnections.$inferSelect;
export type VaultItem = typeof vaultItems.$inferSelect;
export type VaultAuditEvent = typeof vaultAuditEvents.$inferSelect;
export type VaultValue = typeof vaultValues.$inferSelect;
export type Upload = typeof uploads.$inferSelect;
export type Routine = typeof routines.$inferSelect;
export type Memory = typeof memories.$inferSelect;
export type MemoryPageRow = typeof memoryPages.$inferSelect;
export type MemoryRevisionRow = typeof memoryRevisions.$inferSelect;
export type SkillRevisionRow = typeof skillRevisions.$inferSelect;
export type RoutineRun = typeof routineRuns.$inferSelect;
export type LlmCall = typeof llmCalls.$inferSelect;
export type BotGuest = typeof botGuests.$inferSelect;
export type ProviderRow = typeof providers.$inferSelect;
export type ModelRowRecord = typeof models.$inferSelect;

export * from "@groot/core/database/schema";
export * from "@groot/jobs/server/schema";
