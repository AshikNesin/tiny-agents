import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import {
  endpointProblems,
  scanSites,
  type Endpoints,
} from "../../../scripts/check-endpoint-ratchet";

const BOTS = "apps/web/src/server/api/bots/bots.routes.ts";
const CLIENT = "apps/web/src/client/lib/bots-api.ts";

const listed = (unconverted: Endpoints["unconverted"]): Endpoints => ({
  converted: { routines: ["apps/web/src/core-plugins/routines/**"] },
  unconverted,
});

describe("endpoint ratchet", () => {
  it("counts each hand-written site in the app's sources, and nothing outside them", () => {
    const root = mkdtempSync(path.join(tmpdir(), "endpoint-ratchet-"));
    try {
      const write = (file: string, source: string) => {
        mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        writeFileSync(path.join(root, file), source);
      };
      const routes = 'router.get("/streams", (c) => c.body(null));\n';
      write(BOTS, routes + routes);
      write("scripts/server.ts", routes);
      execFileSync("git", ["init", "-q"], { cwd: root });
      expect(scanSites(root)).toEqual({ [BOTS]: { 'GET "/streams"': 2 } });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails a hand-written site the list does not have, though the file's count is unchanged", () => {
    const problems = endpointProblems(
      { [BOTS]: { 'GET "/bots/today"': 1 } },
      listed({ [BOTS]: { 'GET "/bots"': 1 } }),
      null,
    );
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('`GET "/bots/today"` is a new hand-written endpoint');
    expect(problems[0]).toContain("routes().on(endpoint, ...)");
    expect(problems[1]).toContain('allows 1 of `GET "/bots"` but the file has 0');
  });

  it("fails a second copy of a listed site", () => {
    const problems = endpointProblems(
      { [CLIENT]: { 'apiClient.get<Bot[]>("/bots")': 2 } },
      listed({ [CLIENT]: { 'apiClient.get<Bot[]>("/bots")': 1 } }),
      null,
    );
    expect(problems).toEqual([
      `${CLIENT}: \`apiClient.get<Bot[]>("/bots")\` is a new hand-written endpoint. Declare it in apps/web/src/shared/api/<area>.ts with endpoint(), register it with routes().on(endpoint, ...), and call it through client(endpoints) (ADR 0056).`,
    ]);
  });

  it("fails a list that grows against the base branch, and passes a site that moved file", () => {
    const base = listed({ [BOTS]: { 'GET "/bots"': 1 } });
    const moved = { "apps/web/src/server/api/bots/bots.list.ts": { 'GET "/bots"': 1 } };
    expect(endpointProblems(moved, listed(moved), base)).toEqual([]);

    const grown = { [BOTS]: { 'GET "/bots"': 1, 'POST "/bots"': 1 } };
    expect(endpointProblems(grown, listed(grown), base)).toEqual([
      '`POST "/bots"`: scripts/lint/endpoints.json allows 1, up from 0 on the base branch. It only shrinks; a site that moves keeps its entry, and a changed one is new.',
    ]);
  });

  it("allows a named exception, and fails one the file no longer has or one with no reason", () => {
    const stream = { [BOTS]: { 'GET "/events"': 1 } };
    const named = (reason: string): Endpoints => ({
      ...listed({}),
      exceptions: { [BOTS]: { 'GET "/events"': reason } },
    });
    expect(endpointProblems(stream, named("An SSE stream."), null)).toEqual([]);
    expect(endpointProblems({}, named("An SSE stream."), null)).toEqual([
      `${BOTS}: scripts/lint/endpoints.json names \`GET "/events"\` as an exception but the file has none. Delete the exception.`,
    ]);
    expect(endpointProblems(stream, named(" "), null)).toEqual([
      `${BOTS}: the exception for \`GET "/events"\` gives no reason. Say why routes().on() does not fit it.`,
    ]);
  });

  it("fails a second copy of a named exception", () => {
    const problems = endpointProblems(
      { [BOTS]: { 'GET "/events"': 2 } },
      { ...listed({}), exceptions: { [BOTS]: { 'GET "/events"': "An SSE stream." } } },
      null,
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('`GET "/events"` is a new hand-written endpoint');
  });

  it("fails a feature that leaves the converted list", () => {
    const base = listed({});
    expect(endpointProblems({}, { converted: {}, unconverted: {} }, base)).toEqual([
      "routines: scripts/lint/endpoints.json drops it from `converted`. A converted feature stays converted; only a feature whose files are all deleted leaves the list.",
    ]);
  });

  it("lets a feature leave the converted list once its files are all deleted", () => {
    const base = listed({});
    const dropped = { converted: {}, unconverted: {} };
    const asked: string[][] = [];
    const deleted = (paths: string[]) => {
      asked.push(paths);
      return true;
    };
    expect(endpointProblems({}, dropped, base, deleted)).toEqual([]);
    expect(asked).toEqual([base.converted.routines]);
    expect(endpointProblems({}, dropped, base, () => false)).toHaveLength(1);
  });
});
