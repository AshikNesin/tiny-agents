import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { env } from "@groot/core/env";
import { uploadsRoot } from "@groot/core/storage/node";
import { backupArchive } from "../../../../apps/web/src/core-plugins/backup/server/backup.service";

const folder = path.join(uploadsRoot(env), "chat", "backup-test");

afterEach(() => rmSync(folder, { recursive: true, force: true }));

async function unzipped(stream: ReadableStream<Uint8Array>) {
  return unzipSync(new Uint8Array(await new Response(stream).arrayBuffer()));
}

describe("backupArchive", () => {
  it("finishes the zip when an upload is deleted while it is being made", async () => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "kept"), "kept upload");
    writeFileSync(path.join(folder, "gone"), "deleted upload");

    const archive = await backupArchive();
    rmSync(path.join(folder, "gone"));
    const files = await unzipped(archive);

    expect(Buffer.from(files["uploads/chat/backup-test/kept"]!).toString()).toBe("kept upload");
    expect(files["uploads/chat/backup-test/gone"]).toBeUndefined();
    expect(files["app.db"]).toBeDefined();
  });

  it("leaves out a file the storage is still writing", async () => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "original"), "whole");
    writeFileSync(path.join(folder, "extract.json.0f1e2d3c.tmp"), "half");

    const files = await unzipped(await backupArchive());

    expect(
      Object.keys(files).filter((name) => name.startsWith("uploads/chat/backup-test/")),
    ).toEqual(["uploads/chat/backup-test/original"]);
  });
});
