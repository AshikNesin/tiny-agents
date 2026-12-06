import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  closeAgentRuntime,
  openAgentRuntime,
} from "../../../../apps/web/src/server/api/bots/bots.runtime";
import { reloadModels } from "../../../../apps/web/src/server/api/models/models.config";
import { db, providers } from "../../../../apps/web/src/server/db";
import { resetAppTables, until } from "../../fixtures";

afterEach(async () => {
  await closeAgentRuntime();
  await resetAppTables();
});

describe("the Code toolset after a model change", () => {
  it("stops asking to set up once a Claude plan account is added, without a restart", async () => {
    const runtime = await openAgentRuntime({ storePath: ":memory:", env: {}, models: "scripted" });
    const codeHint = () => runtime.listCapabilities().find((c) => c.id === "code")?.setupHint;
    expect(codeHint()).toBe(
      "Turn on Sandbox in Settings → Features to hand coding work to a coding agent.",
    );

    await db.insert(providers).values({ name: "Claude plan", kind: "claude-plan" });
    await reloadModels();

    await until(async () => (codeHint() === undefined ? true : undefined), "the code toolset");
    expect(codeHint()).toBeUndefined();
  });
});
