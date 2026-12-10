import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { api, createTestApp } from "../helpers";
import {
  authToken,
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  startTestSettled,
} from "../fixtures";
import { useFreshTestDatabase } from "../fixtures/test-db";
import { issueStepUp } from "../../../apps/web/src/server/api/vault/vault.stepup";
import { createCodeHub, setCodeHub } from "../../../apps/web/src/server/api/code/code.hub";
import { fakeHarness } from "../code/fake-harness";
import { bots, db } from "../../../apps/web/src/server/db";

const SAMPLES = path.join(
  import.meta.dirname,
  "../../../mobile/android/app/src/test/resources/wire-requests.json",
);

const UNREACHED: Record<string, string> = {
  "code.addGithubDraft":
    "A GitHub draft needs an open PR review. The route parses the same draftSchema for code.addReviewDraft, which reaches it.",
  createMemory: "Retired in favor of PUT /memory/pages; pending Android client migration.",
  updateMemory: "Retired in favor of PUT /memory/pages; pending Android client migration.",
};

interface Sample {
  call: string;
  method: string;
  route: string;
  path: string;
  body: unknown;
}

interface Answer {
  status: number;
  code: string | undefined;
  details: unknown;
}

const app = createTestApp();
let token = "";
let stopSettled: () => Promise<void> = async () => {};

beforeEach(async () => {
  await useFreshTestDatabase();
  token = await authToken("android-requests@example.com");
  stopSettled = startTestSettled(await openAppRuntime());
  await resetAppTables();
  await db.insert(bots).values({ id: "id1", name: "A", modelId: null, conversationId: "9001" });
  setCodeHub(createCodeHub({ instances: [fakeHarness()], listDebounceMs: 5 }))!.start();
});
afterEach(async () => {
  setCodeHub(undefined);
  await stopSettled();
  await closeAppRuntime();
});

const samples = JSON.parse(fs.readFileSync(SAMPLES, "utf8")) as Sample[];

async function send(sample: Sample, body: unknown): Promise<Answer> {
  const response = await api(app, `/api/v1${sample.path.replace(/^\/api\/v1/, "")}`, {
    method: sample.method,
    token,
    json: body,
    headers: { "X-Vault-Step-Up": issueStepUp(1).token },
  });
  return {
    status: response.status,
    code: response.body.error?.code,
    details: response.body.error?.details,
  };
}

const refused = (answer: Answer) => answer.status === 400 && answer.details !== undefined;

const refusedWhole = (answer: Answer) =>
  refused(answer) &&
  (Array.isArray(answer.details)
    ? answer.details.some((issue: { path?: unknown[] }) => issue.path?.length === 0)
    : Object.hasOwn(answer.details as object, "global"));

const isEmpty = (body: unknown) =>
  typeof body === "object" && body !== null && Object.keys(body).length === 0;

describe("Android request bodies", () => {
  it("are accepted by the schema of the route they are sent to", async () => {
    const problems: string[] = [];
    const unreached = new Set<string>();
    const ordered = samples.toSorted(
      (a, b) =>
        Number(a.route === "/api/v1/auth/logout") - Number(b.route === "/api/v1/auth/logout"),
    );
    for (const sample of ordered) {
      const route = `${sample.method} ${sample.route}`;
      const control = await send(sample, []);
      const sent = await send(sample, sample.body);
      if (refusedWhole(control)) {
        if (refused(sent)) {
          problems.push(
            `${sample.call}: ${route} refuses ${JSON.stringify(sample.body)}: ${JSON.stringify(sent.details)}`,
          );
        }
      } else if (!isEmpty(sample.body)) {
        unreached.add(sample.call);
      }
    }
    expect(problems, "Fix the Android body, or the server schema if the app is right").toEqual([]);
    expect(
      [...unreached].sort(),
      "Calls whose body never reached its route's schema: seed what the route needs, or list it in UNREACHED",
    ).toEqual(Object.keys(UNREACHED).sort());
  }, 60_000);
});
