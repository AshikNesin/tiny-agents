/**
 * @vitest-environment jsdom
 *
 * Settings → Features: switches for the opt-in features without a section of
 * their own, and the keys and limits each one uses. A saved key is never shown
 * back, and a value the server environment sets is read-only.
 */
import React from "react";
import { render as renderBare, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { FeatureSettings } from "@/pages/settings/FeatureSettings";
import { fakeApi } from "../fakes/api";
import {
  type CoreField,
  type Features,
  type FeatureSwitchView,
  type OptionsData,
  type OptionView,
} from "../../../apps/web/src/shared/api/options";
import { AppQueryProvider } from "../query-provider";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: AppQueryProvider });

let api: ReturnType<typeof fakeApi>;

const core = (feature: CoreField["feature"], label: string): CoreField => ({
  feature,
  label,
  hint: `${label}, from the server.`,
  placeholder: null,
});

const CORE_OPTIONS: Record<string, CoreField> = {
  pushoverApiToken: core("notifications", "Pushover application token"),
  tinyfishApiKey: core("webSearch", "TinyFish API key"),
  browserLocale: core("browser", "Browser language"),
  sandboxEgressAllowlist: core("sandbox", "Sandbox outbound allowlist"),
  computerDesktopSize: core("computer", "Desktop size"),
  timeZone: core("clock", "Time zone"),
};

function data(overrides: Partial<Record<string, Partial<OptionView>>> = {}): OptionsData {
  const keys = Object.keys(CORE_OPTIONS);
  return {
    options: keys.map((key) => ({
      key,
      secret: key.endsWith("Key") || key.endsWith("Token"),
      value: null,
      set: false,
      env: null,
      field: null,
      core: CORE_OPTIONS[key] ?? null,
      ...overrides[key],
    })),
  };
}

const SWITCHES: FeatureSwitchView[] = [
  { name: "sandbox", title: "Sandbox", description: "Commands on a machine.", needs: null },
  { name: "browser", title: "Browser", description: "Web pages.", needs: null },
  { name: "computer", title: "Computer", description: "A desktop.", needs: "sandbox" },
  { name: "webSearch", title: "Web search", description: "Search the web.", needs: null },
  { name: "voice", title: "Voice input", description: "A mic button.", needs: null },
];

const featuresData = (features: Features, switches = SWITCHES) => ({
  features,
  switches,
  plugins: [],
  sandboxPlaces: [],
  browserPlaces: [],
  botBrowserPlaces: [],
});

const ALL_ON: Features = {
  sandbox: true,
  browser: true,
  computer: true,
  webSearch: true,
  voice: true,
  voiceCalls: true,
};

beforeEach(() => {
  api = fakeApi();
  api.get("/features", () => featuresData(ALL_ON));
});

describe("FeatureSettings", () => {
  it("turns a feature on and then shows its settings", async () => {
    let features: Features = { ...ALL_ON, webSearch: false };
    api.get("/features", () => featuresData(features));
    api.get("/options", () => data());
    const sent: unknown[] = [];
    api.put("/features/:name", (request) => {
      sent.push([request.params.name, request.body]);
      features = { ...features, webSearch: true };
      return featuresData(features);
    });
    render(<FeatureSettings />);

    await screen.findByRole("switch", { name: "Voice input" });
    expect(screen.queryByLabelText("TinyFish API key")).toBeNull();
    await userEvent.click(screen.getByRole("switch", { name: "Web search" }));

    expect(sent).toEqual([["webSearch", { on: true }]]);
    expect(await screen.findByLabelText("TinyFish API key")).toBeTruthy();
  });

  it("leaves browser, sandbox and computer to their own sections", async () => {
    api.get("/options", () => data());
    render(<FeatureSettings />);

    await screen.findByRole("switch", { name: "Web search" });
    expect(screen.queryByRole("switch", { name: "Browser" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Sandbox" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Computer" })).toBeNull();
    expect(screen.queryByLabelText("Browser language")).toBeNull();
    expect(screen.queryByLabelText("Sandbox outbound allowlist")).toBeNull();
    expect(screen.queryByLabelText("Desktop size")).toBeNull();
  });

  it("leaves the clock to Account", async () => {
    api.get("/options", () => data());
    render(<FeatureSettings />);

    await screen.findByRole("switch", { name: "Web search" });
    expect(screen.queryByRole("region", { name: "Clock" })).toBeNull();
    expect(screen.queryByLabelText("Time zone")).toBeNull();
  });

  it("draws each card's title, description and dependency from the switches the server sends", async () => {
    const switches: FeatureSwitchView[] = [
      { name: "sandbox", title: "Sandbox", description: "Commands on a machine.", needs: null },
      {
        name: "webSearch",
        title: "Web lookups",
        description: "Searches run on the sandbox.",
        needs: "sandbox",
      },
      { name: "voice", title: "Dictation", description: "Speak into the composer.", needs: null },
    ];
    api.get("/features", () => featuresData({ ...ALL_ON, sandbox: false }, switches));
    api.get("/options", () => data());
    render(<FeatureSettings />);

    const lookups = await screen.findByRole("switch", { name: "Web lookups" });
    expect(lookups.hasAttribute("data-disabled")).toBe(false);
    expect(screen.getByText("Turn on Sandbox first. Searches run on the sandbox.")).toBeTruthy();
    const dictation = screen.getByRole("switch", { name: "Dictation" });
    expect(dictation.hasAttribute("data-disabled")).toBe(false);
    expect(screen.getByText("Speak into the composer.")).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Browser" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Sandbox" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Computer" })).toBeNull();
  });

  it("saves a key and then shows it only as saved", async () => {
    let state = data();
    api.get("/options", () => state);
    const saved: unknown[] = [];
    api.put("/options/:key", (request) => {
      saved.push([request.params.key, request.body]);
      state = data({ tinyfishApiKey: { set: true } });
      return state;
    });
    render(<FeatureSettings />);

    await userEvent.type(await screen.findByLabelText("TinyFish API key"), "tf-123");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(saved).toEqual([["tinyfishApiKey", { value: "tf-123" }]]);
    const field = await screen.findByPlaceholderText("Saved. Type to replace it.");
    expect((field as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
  });

  it("shows a value the server environment sets as read-only", async () => {
    api.get("/options", () =>
      data({
        tinyfishApiKey: { set: true, env: "TINYFISH_API_KEY" },
      }),
    );
    render(<FeatureSettings />);

    const field = (await screen.findByLabelText("TinyFish API key")) as HTMLInputElement;
    expect(field.disabled).toBe(true);
    expect(screen.getByText("Set in the server environment as TINYFISH_API_KEY.")).toBeTruthy();
  });

  it("draws a core setting with the label and hint the server sends, under the feature it names", async () => {
    api.get("/options", () =>
      data({
        tinyfishApiKey: {
          core: {
            feature: "voice",
            label: "Speech model",
            hint: "Which model transcribes voice input.",
            placeholder: "base.en",
          },
        },
      }),
    );
    render(<FeatureSettings />);

    const field = await screen.findByLabelText("Speech model");
    expect(field.getAttribute("placeholder")).toBe("base.en");
    expect(screen.getByText("Which model transcribes voice input.")).toBeTruthy();
    expect(screen.queryByLabelText("TinyFish API key")).toBeNull();
    const voice = screen.getByRole("region", { name: "Voice input" });
    expect(within(voice).getByRole("switch", { name: "Voice input" })).toBeChecked();
    expect(voice.contains(field)).toBe(true);
    expect(screen.getByRole("region", { name: "Web search" }).contains(field)).toBe(false);
  });
});
