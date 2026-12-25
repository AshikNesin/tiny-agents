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
import { GrootUIProvider } from "@groot/ui/provider";
import { AssistantsSettings } from "../../../apps/web/src/core-plugins/assistants/web/AssistantsSettings";
import { BrowserSettings } from "@/pages/settings/BrowserSettings";
import { FeatureSettings } from "@/pages/settings/FeatureSettings";
import { ObservabilitySettings } from "../../../apps/web/src/core-plugins/observability/web/ObservabilitySettings";
import { OptionFields } from "@/components/OptionFields";
import { PeopleSettings } from "@/pages/settings/PeopleSettings";
import { SandboxSettings } from "@/pages/settings/SandboxSettings";
import { UpdatesSettings } from "@/pages/settings/UpdatesSettings";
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
    "/system/update",
    "/observability",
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
    ["Browser", () => <BrowserSettings />, "Loading browser settings"],
    ["Sandbox", () => <SandboxSettings />, "Loading sandbox settings"],
    ["Features", () => <FeatureSettings />, "Loading features"],
    ["option fields", () => <OptionFields feature="clock" />, "Loading settings"],
    ["Updates", () => <UpdatesSettings />, "Loading updates"],
    ["Log export", () => <ObservabilitySettings />, "Loading log export"],
    ["People", () => <PeopleSettings />, "Loading guests"],
  ] as const)("%s shows one skeleton and no Loading text", async (_name, ui, label) => {
    mount(ui());
    expect(await screen.findAllByRole("status", { name: label })).toHaveLength(1);
    expect(screen.queryByText(/Loading/)).toBeNull();
  });
});
