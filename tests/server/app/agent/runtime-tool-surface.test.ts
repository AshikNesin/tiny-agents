import { Type } from "typebox";
import { describe, expect, it } from "vite-plus/test";
import { until } from "../../fixtures/until";
import { AgentRuntime } from "../../../../packages/agent/src/runtime";
import { defineToolkit, tool } from "../../../../packages/agent/src/toolkit";
import type { CapabilitySelection } from "../../../../packages/agent/src/capabilities";
import type { WaitEvent } from "../../../../packages/agent/src/types";
import { fauxModelConfig, fauxModelRow } from "../../../../packages/agent/src/testing";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";

function deskToolkit(ran: string[]) {
  const run = (name: string) => async () => {
    ran.push(name);
    return { output: [{ type: "text" as const, text: `${name} ran` }] };
  };
  return defineToolkit({
    id: "desk",
    name: "Desk",
    description: "Desk tools",
    tools: [
      tool({
        name: "desk_read",
        label: "Read the desk",
        askLabel: "read the desk",
        summary: "Read the desk",
        description: "Read what is on the desk.",
        policy: { readOnly: true },
        parameters: Type.Object({}),
        execute: run("desk_read"),
      }),
      tool({
        name: "desk_tidy",
        label: "Tidied the desk",
        askLabel: "tidy the desk",
        summary: "Tidy the desk",
        description: "Tidy the desk.",
        parameters: Type.Object({}),
        execute: run("desk_tidy"),
      }),
      tool({
        name: "desk_sell",
        label: "Sold the desk",
        askLabel: "sell the desk",
        summary: "Sell the desk",
        description: "Sell the desk.",
        ownerOnly: true,
        parameters: Type.Object({}),
        execute: run("desk_sell"),
      }),
      tool({
        name: "desk_burn",
        label: "Burned the desk",
        askLabel: "burn the desk",
        summary: "Burn the desk",
        description: "Burn the desk.",
        parameters: Type.Object({}),
        execute: run("desk_burn"),
      }),
    ],
  });
}

const selection: CapabilitySelection = {
  enabled: ["desk"],
  permissions: { desk_read: "allow", desk_tidy: "ask", desk_sell: "allow", desk_burn: "off" },
};

async function open(ownerTurn: boolean) {
  const ran: string[] = [];
  const models = createModels();
  models.setProvider(
    fauxProvider({ provider: "faux", models: [{ id: "unused", name: "Unused" }] }).provider,
  );
  const runtime = await AgentRuntime.open({
    storePath: ":memory:",
    models,
    modelConfig: fauxModelConfig([fauxModelRow("unused", "Unused")]),
    isOwnerTurn: async () => ownerTurn,
    capabilities: [deskToolkit(ran)],
  });
  const ref = await runtime.createConversation({
    systemPrompt: "",
    modelId: "unused",
    capabilities: selection,
  });
  const surface = runtime.toolSurface(selection);
  const call = (name: string) =>
    surface.run({ ref, turn: "t1", name, args: {}, system: "" }, () => {});
  return { runtime, ref, surface, call, ran };
}

describe("AgentRuntime.toolSurface", () => {
  it("lists a selection's tools for a caller that is not an engine, without the ones turned off", async () => {
    const { runtime, surface } = await open(false);
    expect(
      surface.tools.map(({ name, readOnly, ownerOnly }) => ({ name, readOnly, ownerOnly })),
    ).toEqual([
      { name: "desk_read", readOnly: true, ownerOnly: false },
      { name: "desk_tidy", readOnly: false, ownerOnly: false },
      { name: "desk_sell", readOnly: false, ownerOnly: true },
    ]);
    await runtime.close();
  });

  it("runs an allowed tool in a conversation no model has written to", async () => {
    const { runtime, call, ran } = await open(false);
    const result = await call("desk_read");
    expect(result.content).toBe("desk_read ran");
    expect(result.isError).toBeUndefined();
    expect(ran).toEqual(["desk_read"]);
    await runtime.close();
  });

  it("refuses a tool that is off, and an owner-only tool outside an owner turn", async () => {
    const { runtime, call, ran } = await open(false);
    const off = await call("desk_burn");
    expect(off).toMatchObject({ isError: true, content: "desk_burn is off for this bot." });
    const owned = await call("desk_sell");
    expect(owned.isError).toBe(true);
    expect(owned.content).toContain("only the owner can use it");
    expect(ran).toEqual([]);
    await runtime.close();
  });

  it("holds a tool set to ask until the owner approves, then runs it", async () => {
    const { runtime, ref, call, ran } = await open(false);
    const waits: WaitEvent[] = [];
    runtime.onWait((event) => waits.push(event));
    const pending = call("desk_tidy");
    const wait = await until(
      () => waits.find((event) => event.change === "added"),
      "the approval to be asked for",
    );
    expect(wait).toMatchObject({ kind: "approval", conversation: ref, tool: "desk_tidy" });
    expect(ran).toEqual([]);
    expect(runtime.pendingApprovals(ref)).toBe(1);
    await runtime.decideApproval(ref, wait.task, "approved");
    expect((await pending).content).toBe("desk_tidy ran");
    expect(ran).toEqual(["desk_tidy"]);
    await runtime.close();
  });

  it("does not run a tool the owner denies", async () => {
    const { runtime, ref, call, ran } = await open(false);
    const waits: WaitEvent[] = [];
    runtime.onWait((event) => waits.push(event));
    const pending = call("desk_tidy");
    const wait = await until(() => waits.find((event) => event.change === "added"), "the ask");
    await runtime.decideApproval(ref, wait.task, "denied");
    const result = await pending;
    expect(result.isError).toBe(true);
    expect(ran).toEqual([]);
    await runtime.close();
  });
});
