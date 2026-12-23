import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

const repoRoot = process.cwd();
const from = (file: string) => JSON.stringify(path.join(repoRoot, file));

const PRELUDE = `
import { ok } from ${from("packages/core/src/utils/api-response.utils.ts")};
import { endpoint, page, stream } from ${from("apps/web/src/shared/api/endpoint.ts")};
import { reply, routes } from ${from("apps/web/src/server/api/routes.ts")};
import { openSse } from ${from("apps/web/src/server/api/streams/streams.sse.ts")};
import { client, pageUrl } from ${from("apps/web/src/client/lib/endpoint-client.ts")};
import { subscribeSse } from ${from("apps/web/src/client/lib/sse.ts")};
interface Thing { id: string; name: string }
const things = {
  get: endpoint<Thing>()("get", "/things/:id"),
  rename: endpoint<Thing, { name: string }>()("patch", "/things/:id"),
};
const content = page("/things/:id/content");
const ticks = stream<{ type: "tick"; n: number }>()("/things/:id/ticks");
const router = routes();
const api = client(things);
export { ok, reply, router, api, things, content, pageUrl, ticks, openSse, subscribeSse };
`;

const FIXTURES: Record<string, string> = {
  "agrees.ts": `
router.on(things.get, (c) => reply(c, { id: c.req.param("id"), name: "a" }));
router.on(things.rename, "signedIn", async (c) => reply(c, { id: c.req.param("id"), name: "b" }));
export const read: Promise<Thing> = api.get({ params: { id: "t1" } });
export const write: Promise<Thing> = api.rename({ params: { id: 7 }, body: { name: "n" } });
export const href: string = pageUrl(content, { id: "t1" });
export const matched: Promise<Thing> = api.rename({
  params: { id: "t1" },
  body: { name: "n" },
  headers: { "If-Match": "3" },
});
`,
  "stream-agrees.ts": `
router.on(ticks, (c) => openSse(c, (sse) => sse.write({ type: "tick", n: Number(c.req.param("id")) })));
export const sub = subscribeSse(ticks, {
  params: { id: "t1" },
  onEvent: (event) => {
    const n: number = event.n;
    return n;
  },
});
`,
  "server-wrong-stream-event.ts": `
router.on(ticks, (c) => openSse(c, (sse) => sse.write({ type: "tock", n: 1 })));
`,
  "server-stream-plain-response.ts": `
router.on(ticks, () => new Response("data: {}\\n\\n"));
`,
  "client-stream-missing-param.ts": `
export const sub = subscribeSse(ticks, { onEvent: () => undefined });
`,
  "client-stream-wrong-event.ts": `
export const sub = subscribeSse(ticks, {
  params: { id: "t1" },
  onEvent: (event) => {
    const text: string = event.text;
    return text;
  },
});
`,
  "page-url-missing-param.ts": `
export const href = pageUrl(content);
`,
  "client-renamed-param.ts": `
export const read = api.get({ params: { thingId: "t1" } });
`,
  "client-missing-param.ts": `
export const read = api.get({ params: {} });
`,
  "client-wrong-body.ts": `
export const write = api.rename({ params: { id: "t1" }, body: { title: "n" } });
`,
  "server-renamed-param.ts": `
router.on(things.get, (c) => reply(c, { id: c.req.param("thingId"), name: "a" }));
`,
  "server-wrong-response.ts": `
router.on(things.get, (c) => reply(c, { id: 1, name: "a" }));
`,
  "server-plain-ok.ts": `
router.on(things.get, (c) => ok(c, { id: c.req.param("id"), name: "a" }));
`,
  "server-missing-tier.ts": `
router.on(things.rename, async (c) => reply(c, { id: c.req.param("id"), name: "b" }));
`,
};

let dir: string;
let errors: Map<string, string[]>;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "endpoint-types-"));
  for (const [file, body] of Object.entries(FIXTURES)) {
    writeFileSync(path.join(dir, file), PRELUDE + body);
  }
  writeFileSync(
    path.join(dir, "tsconfig.json"),
    JSON.stringify({
      extends: path.join(repoRoot, "tsconfig.json"),
      compilerOptions: { rootDir: "/", noEmit: true },
      include: [path.join(dir, "*.ts")],
    }),
  );
  const run = spawnSync(
    path.join(repoRoot, "node_modules/.bin/tsc"),
    ["-p", path.join(dir, "tsconfig.json"), "--pretty", "false"],
    { cwd: repoRoot, encoding: "utf8" },
  );
  if (run.error || run.signal) {
    throw new Error(
      `tsc did not finish (${run.error?.message ?? run.signal}), so its errors are unknown. SIGKILL means the machine ran out of memory.\n${run.stderr}`,
    );
  }
  errors = new Map();
  let current: string[] | undefined;
  for (const line of run.stdout.split("\n")) {
    const match = /^(.+?)\(\d+,\d+\): error (TS\d+): (.*)$/.exec(line);
    if (match) {
      const file = path.basename(match[1]!);
      current = [...(errors.get(file) ?? []), `${match[2]} ${match[3]}`];
      errors.set(file, current);
    } else if (current && line.trim()) {
      current[current.length - 1] += `\n${line}`;
    }
  }
}, 120_000);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

const codes = (file: string) => (errors.get(file) ?? []).map((text) => text.slice(0, 6));

describe("an endpoint descriptor", () => {
  it("compiles when the handler and the call agree with it", () => {
    expect(errors.get("agrees.ts") ?? []).toEqual([]);
  });

  it("fails a client call that renames a path param", () => {
    expect(codes("client-renamed-param.ts")).toEqual(["TS2353"]);
    expect(errors.get("client-renamed-param.ts")![0]).toContain("'thingId'");
  });

  it("fails a client call that leaves a path param out", () => {
    expect(codes("client-missing-param.ts")).toEqual(["TS2741"]);
    expect(errors.get("client-missing-param.ts")![0]).toContain("'id'");
  });

  it("fails a client call whose body is not the declared body", () => {
    expect(codes("client-wrong-body.ts")).toEqual(["TS2353"]);
  });

  it("fails a page url that leaves a path param out", () => {
    expect(codes("page-url-missing-param.ts")).toEqual(["TS2554"]);
  });

  it("fails a handler that reads a path param the path does not have", () => {
    expect(codes("server-renamed-param.ts")).toEqual(["TS2345"]);
    expect(errors.get("server-renamed-param.ts")![0]).toContain(
      "'string | undefined' is not assignable to type 'string'",
    );
  });

  it("fails a handler whose response is not the declared one, naming it", () => {
    const [error] = errors.get("server-wrong-response.ts") ?? [];
    expect(error).toContain(
      "'EndpointReply<{ id: number; name: string; }>' is not assignable to type 'EndpointReply<Thing>'",
    );
    expect(error).not.toContain("JSONRespondReturn");
  });

  it("fails a handler that answers with a plain ok()", () => {
    const [error] = errors.get("server-plain-ok.ts") ?? [];
    expect(error).toContain("Property '[replied]' is missing");
    expect(error).toContain("EndpointReply<Thing>");
  });

  it("compiles a stream whose handler and subscriber agree with its descriptor", () => {
    expect(errors.get("stream-agrees.ts") ?? []).toEqual([]);
  });

  it("fails a stream handler that writes an event the descriptor does not declare", () => {
    expect(errors.get("server-wrong-stream-event.ts")?.[0]).toContain(
      "Type '\"tock\"' is not assignable",
    );
  });

  it("fails a stream handler that answers with a plain Response", () => {
    expect(errors.get("server-stream-plain-response.ts")?.[0]).toContain("StreamReply<");
  });

  it("fails a subscriber that leaves a stream's path param out", () => {
    expect(errors.get("client-stream-missing-param.ts")?.[0]).toContain("'params'");
  });

  it("fails a subscriber that reads a field its stream's events do not have", () => {
    expect(errors.get("client-stream-wrong-event.ts")?.[0]).toContain("'text'");
  });

  it("fails a write endpoint registered without an access tier", () => {
    expect(codes("server-missing-tier.ts")[0]).toBe("TS2345");
    expect(errors.get("server-missing-tier.ts")![0]).toContain("[access: RouteAccess, handler:");
  });
});
