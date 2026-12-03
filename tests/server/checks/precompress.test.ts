import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { precompress } from "../../../scripts/lib/precompress.mjs";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function clientDist() {
  const dir = mkdtempSync(path.join(tmpdir(), "precompress-"));
  dirs.push(dir);
  mkdirSync(path.join(dir, "assets"));
  return dir;
}

describe("precompress", () => {
  it("writes .br and .gz copies that unpack to the original asset", async () => {
    const dir = clientDist();
    const source = "export const greeting = 'hello';\n".repeat(200);
    writeFileSync(path.join(dir, "assets", "index-abc.js"), source);

    expect(await precompress(dir)).toBe(1);

    const br = readFileSync(path.join(dir, "assets", "index-abc.js.br"));
    const gz = readFileSync(path.join(dir, "assets", "index-abc.js.gz"));
    expect(brotliDecompressSync(br).toString()).toBe(source);
    expect(gunzipSync(gz).toString()).toBe(source);
    expect(br.length).toBeLessThan(source.length / 10);
  });

  it("skips source maps, images and files under 1 KB", async () => {
    const dir = clientDist();
    writeFileSync(path.join(dir, "assets", "index-abc.js.map"), "x".repeat(5000));
    writeFileSync(path.join(dir, "icon-512.png"), "x".repeat(5000));
    writeFileSync(path.join(dir, "assets", "tiny-abc.js"), "export {};\n");

    expect(await precompress(dir)).toBe(0);

    expect(existsSync(path.join(dir, "assets", "index-abc.js.map.br"))).toBe(false);
    expect(existsSync(path.join(dir, "icon-512.png.br"))).toBe(false);
    expect(existsSync(path.join(dir, "assets", "tiny-abc.js.br"))).toBe(false);
  });
});
