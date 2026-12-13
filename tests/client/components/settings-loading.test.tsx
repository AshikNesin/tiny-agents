/**
 * @vitest-environment jsdom
 *
 * Every settings section waits the same way: one skeleton from
 * @groot/ui/loading-skeleton, announced as a status, never a bare "Loading…"
 * line. Each request here never answers, so the section stays loading.
 */
import React from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { GrootUIProvider } from "@groot/ui";
import { AssistantsSettings } from "@/components/AssistantsSettings";
import { FeatureSettings } from "@/components/FeatureSettings";
import { KeyedOptionFields } from "@/components/OptionFields";
import { PeopleSettings } from "@/components/PeopleSettings";
import { ToolDefaultsSettings } from "@/components/ToolDefaultsSettings";
import { UpdatesSettings } from "@/components/UpdatesSettings";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

const never = () => new Promise<never>(() => {});

beforeEach(() => {
  api = fakeApi();
  for (const path of [
    "/assistants",
    "/mcp/keys",
    "/mcp/connections",
    "/bots",
    "/features",
    "/options",
    "/sandbox-key",
    "/capabilities",
    "/tool-permissions",
    "/system/update",
    "/people",
  ]) {
    api.get(path, never);
  }
});

function mount(ui: React.ReactElement) {
  render(
    <AppQueryProvider>
      <GrootUIProvider>{ui}</GrootUIProvider>
    </AppQueryProvider>,
  );
}

describe("settings sections while they load", () => {
  it.each([
    ["Assistants", () => <AssistantsSettings />, "Loading assistants"],
    ["Features", () => <FeatureSettings />, "Loading features"],
    ["option fields", () => <KeyedOptionFields keys={["sandboxHost"]} />, "Loading settings"],
    ["Tools", () => <ToolDefaultsSettings />, "Loading tools"],
    ["Updates", () => <UpdatesSettings />, "Loading updates"],
    ["People", () => <PeopleSettings />, "Loading guests"],
  ] as const)("%s shows one skeleton and no Loading text", async (_name, ui, label) => {
    mount(ui());
    expect(await screen.findAllByRole("status", { name: label })).toHaveLength(1);
    expect(screen.queryByText(/Loading/)).toBeNull();
  });
});
