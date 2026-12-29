import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  downloadLocalVoice,
  localVoiceStatus,
} from "../../../../apps/web/src/core-plugins/calls/server/providers/local.models";
import type { ModelFile } from "../../../../apps/web/src/core-plugins/dictation/server/public";

const VOICE = Buffer.alloc(3_000_000, "v");
const EARS = Buffer.alloc(1_000_000, "e");

let dir = "";
let server: Server;
let requests: string[] = [];
let files: { voice: ModelFile; ears: ModelFile };

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tiny-agents-voice-models-"));
  vi.stubEnv("AGENT_DB_PATH", join(dir, "agent.db"));
  requests = [];
  server = createServer((req, res) => {
    requests.push(req.url!);
    res.end(req.url === "/voice" ? VOICE : EARS);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const model = (name: string, body: Buffer): ModelFile => ({
    url: `${origin}/${name}`,
    file: `${name}.bin`,
    size: body.length,
    sha256: createHash("sha256").update(body).digest("hex"),
  });
  files = { voice: model("voice", VOICE), ears: model("ears", EARS) };
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

describe("downloading the local speech models", () => {
  it("fetches only what is missing, once, and is then ready", async () => {
    const all = [files.voice, files.ears];
    expect(await localVoiceStatus(all)).toEqual({ state: "missing", downloadMb: 4, error: null });

    await downloadLocalVoice([files.ears]);
    expect(await localVoiceStatus(all)).toEqual({ state: "missing", downloadMb: 3, error: null });

    const first = downloadLocalVoice(all);
    const second = downloadLocalVoice(all);
    expect((await localVoiceStatus(all)).state).toBe("downloading");
    await Promise.all([first, second]);
    expect(await localVoiceStatus(all)).toEqual({ state: "ready" });
    expect(requests).toEqual(["/ears", "/voice"]);
    expect((await readFile(join(dir, "speech", "voice.bin"))).equals(VOICE)).toBe(true);
  });

  it("refuses a file that is not the pinned one, says so, and can be tried again", async () => {
    const wrong = { ...files.voice, sha256: "0".repeat(64) };
    await downloadLocalVoice([wrong]);
    expect(await localVoiceStatus([wrong])).toEqual({
      state: "missing",
      downloadMb: 3,
      error: "The downloaded speech model did not match its checksum",
    });
    expect(await readdir(join(dir, "speech"))).toEqual([]);

    await downloadLocalVoice([files.voice]);
    expect(await localVoiceStatus([files.voice])).toEqual({ state: "ready" });
  });
});
