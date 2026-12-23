import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Zip, ZipPassThrough } from "fflate";
import { env } from "@groot/core/env";
import { uploadsRoot } from "@groot/core/storage/node";
import { db } from "../../../server/db";
import { agentDbPath, secretsFile } from "../../../server/env";

interface Entry {
  name: string;
  file: string;
}

function filesUnder(root: string, prefix: string): Entry[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile() && !item.name.endsWith(".tmp"))
    .map((item) => {
      const file = path.join(item.parentPath, item.name);
      return { name: `${prefix}/${path.relative(root, file).split(path.sep).join("/")}`, file };
    });
}

async function snapshots(dir: string): Promise<Entry[]> {
  const entries: Entry[] = [{ name: "app.db", file: path.join(dir, "app.db") }];
  await db.$client.backup(entries[0]!.file);
  const agent = agentDbPath();
  if (existsSync(agent)) {
    const file = path.join(dir, "agent.db");
    db.$client.prepare("ATTACH DATABASE ? AS agent_backup").run(agent);
    try {
      db.$client.prepare("VACUUM agent_backup INTO ?").run(file);
    } finally {
      db.$client.exec("DETACH DATABASE agent_backup");
    }
    entries.push({ name: "agent.db", file });
  }
  const secrets = secretsFile();
  if (existsSync(secrets)) entries.push({ name: "secrets.json", file: secrets });
  return entries;
}

async function addFile(zip: Zip, entry: Entry): Promise<void> {
  const handle = await open(entry.file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!handle) return;
  const part = new ZipPassThrough(entry.name);
  part.mtime = (
    await handle.stat().catch(async (error: unknown) => {
      await handle.close();
      throw error;
    })
  ).mtime;
  zip.add(part);
  return new Promise((resolve, reject) => {
    const stream = handle.createReadStream();
    stream.on("data", (chunk) => part.push(chunk as Buffer));
    stream.on("end", () => {
      part.push(new Uint8Array(0), true);
      resolve();
    });
    stream.on("error", reject);
  });
}

export async function backupArchive(): Promise<ReadableStream<Uint8Array>> {
  const dir = mkdtempSync(path.join(tmpdir(), "tiny-agents-backup-"));
  const entries = [...(await snapshots(dir)), ...filesUnder(uploadsRoot(env), "uploads")];
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const zip = new Zip((error, chunk, final) => {
        if (error) {
          controller.error(error);
          return;
        }
        controller.enqueue(chunk);
        if (final) controller.close();
      });
      try {
        for (const entry of entries) await addFile(zip, entry);
        zip.end();
      } catch (error) {
        controller.error(error);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  });
}
