import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import {
  isBinaryKind,
  kindOfName,
  type ArtifactBody,
  type ArtifactCommit,
  type ArtifactRef,
  type ArtifactSnapshot,
} from "@tiny-agents/agent";
import {
  artifactBlobs,
  artifacts,
  artifactSeen,
  artifactVersions,
  bots,
  db,
} from "../../../server/db";
import type {
  ArtifactDetail,
  ArtifactListItem,
  ArtifactVersion,
  ArtifactVersionOp,
} from "../contract";
import { artifactPreview, PREVIEW_SOURCE_CHARS } from "./artifacts.preview";

type ArtifactRow = typeof artifacts.$inferSelect;
type VersionRow = typeof artifactVersions.$inferSelect;

export interface NewArtifact {
  botId: string;
  conversationId: string;
  sourceKey: string;
  title: string;
  name: string;
  content: ArtifactBody;
}

export interface ArtifactChange {
  botId: string;
  conversationId: string;
  sourceKey: string;
  slug: string;
  baseSeq: number;
  op: Exclude<ArtifactVersionOp, "create">;
  title?: string;
  name?: string;
  content: ArtifactBody;
  author?: "bot" | "owner";
}

const sha256 = (body: ArtifactBody) => createHash("sha256").update(body).digest("hex");

const ID_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

function newSlug(): string {
  const bytes = randomBytes(6);
  let out = "art_";
  for (const byte of bytes) out += ID_ALPHABET[byte % ID_ALPHABET.length];
  return out;
}

function nameOf(row: ArtifactRow): string {
  return row.name ?? `${row.slug}.${row.kind === "markdown" ? "md" : (row.language ?? "txt")}`;
}

function refOf(row: ArtifactRow, seq = row.headSeq, conversationId?: string): ArtifactRef {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    name: nameOf(row),
    kind: row.kind,
    language: row.language,
    seq,
    ...(conversationId !== undefined
      ? { updatedAt: row.updatedAt.toISOString(), here: row.conversationId === conversationId }
      : {}),
  };
}

function versionBySource(sourceKey: string) {
  return db
    .select({ artifact: artifacts, seq: artifactVersions.seq })
    .from(artifactVersions)
    .innerJoin(artifacts, eq(artifacts.id, artifactVersions.artifactId))
    .where(eq(artifactVersions.sourceKey, sourceKey))
    .get();
}

function findRow(botId: string, slug: string, conversationId: string): ArtifactRow | undefined {
  return db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.botId, botId), eq(artifacts.slug, slug)))
    .orderBy(desc(sql`${artifacts.conversationId} = ${conversationId}`), desc(artifacts.updatedAt))
    .get();
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function stored(tx: Tx, body: ArtifactBody) {
  const hash = sha256(body);
  if (typeof body === "string") return { content: body, contentSha256: hash, blobSha256: null };
  tx.insert(artifactBlobs)
    .values({ sha256: hash, bytes: Buffer.from(body), size: body.length })
    .onConflictDoNothing()
    .run();
  return { content: "", contentSha256: hash, blobSha256: hash };
}

function shapeOf(name: string, body: ArtifactBody) {
  const shape = kindOfName(name);
  if (typeof body === "string") {
    if (isBinaryKind(shape.kind)) throw new Error(`${name} is a binary file; it can't hold text.`);
    return shape;
  }
  return isBinaryKind(shape.kind) ? shape : { kind: "file" as const, language: null };
}

function bodyOf(version: VersionRow): ArtifactBody {
  if (!version.blobSha256) return version.content;
  const found = db
    .select({ bytes: artifactBlobs.bytes })
    .from(artifactBlobs)
    .where(eq(artifactBlobs.sha256, version.blobSha256))
    .get();
  if (!found) throw new Error(`The bytes of version ${version.seq} are missing.`);
  return new Uint8Array(found.bytes);
}

function markSeen(tx: Tx | typeof db, artifactId: string, conversationId: string, seq: number) {
  tx.insert(artifactSeen)
    .values({ artifactId, conversationId, seq })
    .onConflictDoUpdate({
      target: [artifactSeen.artifactId, artifactSeen.conversationId],
      set: { seq },
    })
    .run();
}

function unusedSlug(tx: Tx, botId: string): string {
  for (let tries = 0; tries < 5; tries++) {
    const slug = newSlug();
    const taken = tx
      .select({ id: artifacts.id })
      .from(artifacts)
      .where(and(eq(artifacts.botId, botId), eq(artifacts.slug, slug)))
      .get();
    if (!taken) return slug;
  }
  throw new Error("Could not pick a free artifact id; try again.");
}

export function createArtifact(input: NewArtifact): ArtifactRef {
  return db.transaction((tx) => {
    const replayed = versionBySource(input.sourceKey);
    if (replayed) return refOf(replayed.artifact, replayed.seq);
    const { kind, language } = shapeOf(input.name, input.content);
    const row = tx
      .insert(artifacts)
      .values({
        botId: input.botId,
        conversationId: input.conversationId,
        slug: unusedSlug(tx, input.botId),
        title: input.title,
        name: input.name,
        kind,
        language,
        headSeq: 1,
      })
      .returning()
      .get();
    tx.insert(artifactVersions)
      .values({
        artifactId: row.id,
        seq: 1,
        op: "create",
        title: input.title,
        ...stored(tx, input.content),
        sourceKey: input.sourceKey,
        conversationId: input.conversationId,
      })
      .run();
    markSeen(tx, row.id, input.conversationId, 1);
    return refOf(row);
  });
}

export function commitArtifact(change: ArtifactChange): ArtifactCommit | undefined {
  return db.transaction((tx) => {
    const replayed = versionBySource(change.sourceKey);
    if (replayed) return { artifact: refOf(replayed.artifact, replayed.seq) };
    const row = findRow(change.botId, change.slug, change.conversationId);
    if (!row) return undefined;
    return appendVersion(tx, row, change);
  });
}

function appendVersion(
  tx: Tx,
  row: ArtifactRow,
  change: Omit<ArtifactChange, "botId" | "slug" | "conversationId"> & { conversationId?: string },
): ArtifactCommit {
  if (row.headSeq !== change.baseSeq) return { stale: refOf(row) };
  if (isBinaryKind(row.kind) !== (typeof change.content !== "string")) {
    throw new Error(
      `${row.slug} is ${isBinaryKind(row.kind) ? "a binary file" : "text"}; this content is not. Create a new artifact for it.`,
    );
  }
  const renamed = change.name !== undefined && change.name !== nameOf(row);
  const shape = renamed ? shapeOf(change.name!, change.content) : undefined;
  if (shape && shape.kind !== row.kind) {
    throw new Error(
      `${change.name} would show as ${shape.kind}, but ${row.slug} is ${row.kind}. Keep the extension, or create a new artifact.`,
    );
  }
  const seq = row.headSeq + 1;
  const title = change.title ?? row.title;
  tx.insert(artifactVersions)
    .values({
      artifactId: row.id,
      seq,
      op: change.op,
      title,
      ...stored(tx, change.content),
      sourceKey: change.sourceKey,
      author: change.author ?? "bot",
      conversationId: change.conversationId ?? null,
    })
    .run();
  const updated = tx
    .update(artifacts)
    .set({
      headSeq: seq,
      title,
      updatedAt: new Date(),
      ...(renamed ? { name: change.name, language: shape!.language } : {}),
    })
    .where(and(eq(artifacts.id, row.id), eq(artifacts.headSeq, row.headSeq)))
    .returning()
    .get();
  if (!updated) throw new Error(`Artifact "${row.slug}" changed while saving; try again.`);
  if (change.conversationId) markSeen(tx, row.id, change.conversationId, seq);
  return { artifact: refOf(updated) };
}

function versionRow(artifactId: string, seq: number): VersionRow | undefined {
  return db
    .select()
    .from(artifactVersions)
    .where(and(eq(artifactVersions.artifactId, artifactId), eq(artifactVersions.seq, seq)))
    .get();
}

export function readArtifact(
  botId: string,
  conversationId: string,
  slug: string,
  seq?: number,
): ArtifactSnapshot | undefined {
  const row = findRow(botId, slug, conversationId);
  if (!row) return undefined;
  const version = versionRow(row.id, seq ?? row.headSeq);
  if (!version) return undefined;
  if (version.seq === row.headSeq) markSeen(db, row.id, conversationId, version.seq);
  return { ...refOf(row, version.seq), title: version.title, content: bodyOf(version) };
}

export function seenSeq(botId: string, conversationId: string, slug: string): number | undefined {
  const row = findRow(botId, slug, conversationId);
  if (!row) return undefined;
  return db
    .select({ seq: artifactSeen.seq })
    .from(artifactSeen)
    .where(
      and(eq(artifactSeen.artifactId, row.id), eq(artifactSeen.conversationId, conversationId)),
    )
    .get()?.seq;
}

export function listArtifacts(botId: string, conversationId: string): ArtifactRef[] {
  return db
    .select()
    .from(artifacts)
    .where(eq(artifacts.botId, botId))
    .orderBy(desc(artifacts.updatedAt), asc(artifacts.createdAt))
    .all()
    .map((row) => refOf(row, row.headSeq, conversationId));
}

const LIBRARY_LIMIT = 500;

export function artifactLibrary(): ArtifactListItem[] {
  return db
    .select({
      artifact: artifacts,
      botName: bots.name,
      head: sql<
        string | null
      >`substr(${artifactVersions.content}, CASE WHEN ${artifacts.kind} = 'html' THEN max(1, instr(lower(${artifactVersions.content}), '<body')) ELSE 1 END, ${PREVIEW_SOURCE_CHARS})`,
    })
    .from(artifacts)
    .innerJoin(bots, eq(bots.id, artifacts.botId))
    .leftJoin(
      artifactVersions,
      and(
        eq(artifactVersions.artifactId, artifacts.id),
        eq(artifactVersions.seq, artifacts.headSeq),
      ),
    )
    .orderBy(desc(artifacts.updatedAt))
    .limit(LIBRARY_LIMIT)
    .all()
    .map(({ artifact: row, botName, head }) => ({
      id: row.id,
      botId: row.botId,
      botName,
      slug: row.slug,
      title: row.title,
      name: nameOf(row),
      kind: row.kind,
      headSeq: row.headSeq,
      preview: artifactPreview(row.kind, head ?? ""),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
}

function ownedRow(botId: string, artifactId: string): ArtifactRow {
  const row = db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, artifactId), eq(artifacts.botId, botId)))
    .get();
  if (!row) throw Boom.notFound("Artifact not found");
  return row;
}

export function artifactDetail(botId: string, artifactId: string): ArtifactDetail {
  const row = ownedRow(botId, artifactId);
  const versions = db
    .select({
      seq: artifactVersions.seq,
      op: artifactVersions.op,
      title: artifactVersions.title,
      author: artifactVersions.author,
      createdAt: artifactVersions.createdAt,
    })
    .from(artifactVersions)
    .where(eq(artifactVersions.artifactId, row.id))
    .orderBy(desc(artifactVersions.seq))
    .all();
  return {
    id: row.id,
    botId: row.botId,
    slug: row.slug,
    title: row.title,
    name: nameOf(row),
    kind: row.kind,
    language: row.language,
    headSeq: row.headSeq,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    versions: versions.map((v) => ({ ...v, createdAt: v.createdAt.toISOString() })),
  };
}

export function artifactVersion(botId: string, artifactId: string, seq: number): ArtifactVersion {
  const row = ownedRow(botId, artifactId);
  const version = versionRow(row.id, seq);
  if (!version) throw Boom.notFound("Version not found");
  return {
    seq: version.seq,
    op: version.op,
    title: version.title,
    content: version.content,
    createdAt: version.createdAt.toISOString(),
  };
}

export function artifactRaw(
  botId: string,
  artifactId: string,
  seq: number,
): { bytes: Buffer; name: string; kind: ArtifactDetail["kind"] } {
  const row = ownedRow(botId, artifactId);
  const version = versionRow(row.id, seq);
  if (!version) throw Boom.notFound("Version not found");
  return { bytes: Buffer.from(bodyOf(version)), name: nameOf(row), kind: row.kind };
}

export function saveArtifact(
  botId: string,
  artifactId: string,
  baseSeq: number,
  content: string,
): ArtifactDetail {
  db.transaction((tx) => {
    const row = ownedRow(botId, artifactId);
    if (isBinaryKind(row.kind)) throw Boom.badRequest("Only text artifacts can be edited here.");
    if (row.headSeq !== baseSeq) {
      throw Boom.conflict(
        `This artifact changed to v${row.headSeq} while you were editing. Copy your text, reload, and save again.`,
      );
    }
    appendVersion(tx, row, {
      sourceKey: `owner-save:${row.id}:${baseSeq}`,
      baseSeq,
      op: "edit",
      content,
      author: "owner",
    });
  });
  return artifactDetail(botId, artifactId);
}

export function artifactNotices(conversationId: string): string | undefined {
  const rows = db
    .select({
      slug: artifacts.slug,
      title: artifacts.title,
      head: artifacts.headSeq,
      seen: artifactSeen.seq,
    })
    .from(artifactSeen)
    .innerJoin(artifacts, eq(artifacts.id, artifactSeen.artifactId))
    .innerJoin(
      artifactVersions,
      and(
        eq(artifactVersions.artifactId, artifacts.id),
        eq(artifactVersions.seq, artifacts.headSeq),
      ),
    )
    .where(
      and(
        eq(artifactSeen.conversationId, conversationId),
        sql`${artifacts.headSeq} > ${artifactSeen.seq}`,
        eq(artifactVersions.author, "owner"),
      ),
    )
    .orderBy(asc(artifacts.slug))
    .all();
  if (rows.length === 0) return undefined;
  return rows
    .map(
      (r) =>
        `The owner changed ${r.slug} "${r.title}" to v${r.head} after you saw v${r.seen}. Read it before you change it.`,
    )
    .join("\n");
}

export function restoreArtifact(botId: string, artifactId: string, seq: number): ArtifactDetail {
  db.transaction((tx) => {
    const row = ownedRow(botId, artifactId);
    const version = versionRow(row.id, seq);
    if (!version) throw Boom.notFound("Version not found");
    if (seq === row.headSeq) throw Boom.badRequest("That version is already the latest");
    appendVersion(tx, row, {
      sourceKey: `restore:${row.id}:${row.headSeq}`,
      baseSeq: row.headSeq,
      op: "restore",
      title: version.title,
      content: bodyOf(version),
      author: "owner",
    });
  });
  return artifactDetail(botId, artifactId);
}
