import { relations } from "drizzle-orm";
import {
  blob,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";
import type { ArtifactKind, ArtifactVersionOp } from "../../core-plugins/artifacts/contract";
import { createdAt, id, ms } from "./schema.columns";
import { bots } from "./schema";

export const artifacts = sqliteTable(
  "artifacts",
  {
    id: id(),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").notNull(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    name: text("name"),
    kind: text("kind").$type<ArtifactKind>().notNull(),
    language: text("language"),
    headSeq: integer("head_seq").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: ms("updated_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    unique("artifacts_conversation_slug_unique").on(t.conversationId, t.slug),
    index("artifacts_bot_id_idx").on(t.botId),
    index("artifacts_bot_slug_idx").on(t.botId, t.slug),
  ],
);

export const artifactBlobs = sqliteTable("artifact_blobs", {
  sha256: text("sha256").primaryKey(),
  bytes: blob("bytes", { mode: "buffer" }).notNull(),
  size: integer("size").notNull(),
  createdAt: createdAt(),
});

export const artifactVersions = sqliteTable(
  "artifact_versions",
  {
    id: id(),
    artifactId: text("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    op: text("op").$type<ArtifactVersionOp>().notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    contentSha256: text("content_sha256").notNull(),
    blobSha256: text("blob_sha256").references(() => artifactBlobs.sha256),
    sourceKey: text("source_key").unique(),
    author: text("author").$type<"bot" | "owner">().notNull().default("bot"),
    conversationId: text("conversation_id"),
    createdAt: createdAt(),
  },
  (t) => [unique("artifact_versions_artifact_seq_unique").on(t.artifactId, t.seq)],
);

export const artifactSeen = sqliteTable(
  "artifact_seen",
  {
    artifactId: text("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").notNull(),
    seq: integer("seq").notNull(),
  },
  (t) => [primaryKey({ columns: [t.artifactId, t.conversationId] })],
);

export const artifactsRelations = relations(artifacts, ({ many }) => ({
  versions: many(artifactVersions),
}));

export const artifactVersionsRelations = relations(artifactVersions, ({ one }) => ({
  artifact: one(artifacts, { fields: [artifactVersions.artifactId], references: [artifacts.id] }),
}));
