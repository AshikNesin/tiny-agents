/**
 * @vitest-environment jsdom
 *
 * Settings → Features: switches for the opt-in features, and the keys and
 * limits each one uses. A saved key is never shown back, and a value the
 * server environment sets is read-only.
 */
import React from "react";
import { render as renderBare, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { FeatureSettings } from "@/components/FeatureSettings";
import { fakeApi } from "../fakes/api";
import {
  OPTION_KEYS,
  type Features,
  type OptionsData,
  type OptionView,
} from "../../../apps/web/src/shared/api/options";
import { AppQueryProvider } from "../query-provider";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: AppQueryProvider });

let api: ReturnType<typeof fakeApi>;

function data(overrides: Partial<Record<string, Partial<OptionView>>> = {}): OptionsData {
  return {
    options: OPTION_KEYS.map((key) => ({
      key,
      secret: key.endsWith("Key") || key.endsWith("Token"),
      value: null,
      set: false,
      env: null,
      ...overrides[key],
    })),
  };
}

const ALL_ON: Features = {
  sandbox: true,
  browser: true,
  computer: true,
  webSearch: true,
  voice: true,
};

beforeEach(() => {
  api = fakeApi();
  api.get("/features", () => ({ features: ALL_ON, plugins: [] }));
  api.get("/features/sandbox/key", () => ({ publicKey: "ssh-ed25519 AAAAC3Nza tiny-agents" }));
});

describe("FeatureSettings", () => {
  it("turns a feature on and then shows its settings", async () => {
    let features: Features = { ...ALL_ON, browser: false };
    api.get("/features", () => ({ features, plugins: [] }));
    api.get("/options", () => data());
    const sent: unknown[] = [];
    api.put("/features/:name", (request) => {
      sent.push([request.params.name, request.body]);
      features = { ...features, browser: true };
      return { features, plugins: [] };
    });
    render(<FeatureSettings />);

    await screen.findByLabelText("Sandbox host");
    expect(screen.queryByLabelText("Browser language")).toBeNull();
    await userEvent.click(screen.getByRole("switch", { name: "Browser" }));

    expect(sent).toEqual([["browser", { on: true }]]);
    expect(await screen.findByLabelText("Browser language")).toBeTruthy();
  });

  it("keeps Computer off until the sandbox is on", async () => {
    api.get("/features", () => ({
      features: { ...ALL_ON, sandbox: false, computer: false },
      plugins: [],
    }));
    api.get("/options", () => data());
    render(<FeatureSettings />);

    const computer = await screen.findByRole("switch", { name: "Computer" });
    expect(computer.hasAttribute("data-disabled")).toBe(true);
    expect(screen.getByText(/Turn on Sandbox first/)).toBeTruthy();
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
        browserLocale: { value: "de-DE", set: true, env: "BROWSER_LOCALE" },
      }),
    );
    render(<FeatureSettings />);

    const field = (await screen.findByLabelText("Browser language")) as HTMLInputElement;
    expect(field.value).toBe("de-DE");
    expect(field.disabled).toBe(true);
    expect(screen.getByText("Set in the server environment as BROWSER_LOCALE.")).toBeTruthy();
  });

  it("shows the sandbox's SSH public key to put on the VM", async () => {
    api.get("/options", () => data());
    render(<FeatureSettings />);

    expect(await screen.findByText("ssh-ed25519 AAAAC3Nza tiny-agents")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy SSH key" })).toBeTruthy();
    expect(screen.getByText(/authorized_keys/)).toBeTruthy();
  });

  it("moves the sandbox to Instabox and asks for its key instead of a host", async () => {
    let state = data();
    api.get("/options", () => state);
    const saved: unknown[] = [];
    api.put("/options/:key", (request) => {
      const { key } = request.params as { key: string };
      const { value } = request.body as { value: string };
      saved.push([key, value]);
      state = data({
        sandboxProvider: { value: "instabox", set: true },
        ...(key === "sandboxInstaboxApiKey" ? { sandboxInstaboxApiKey: { set: true } } : {}),
      });
      return state;
    });
    render(<FeatureSettings />);

    await screen.findByLabelText("Sandbox host");
    await userEvent.click(screen.getByRole("radio", { name: "Instabox" }));

    expect(await screen.findByLabelText("Instabox API key")).toBeTruthy();
    expect(screen.queryByLabelText("Sandbox host")).toBeNull();
    expect(screen.queryByText("ssh-ed25519 AAAAC3Nza tiny-agents")).toBeNull();
    await userEvent.type(screen.getByLabelText("Instabox API key"), "ibk_123");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(saved).toEqual([
      ["sandboxProvider", "instabox"],
      ["sandboxInstaboxApiKey", "ibk_123"],
    ]);
    expect(await screen.findByPlaceholderText("Saved. Type to replace it.")).toBeTruthy();
  });

  it("says the server environment chose a MicroVM, and offers no choice", async () => {
    api.get("/options", () =>
      data({ sandboxProvider: { value: "microvm", set: true, env: "SANDBOX_PROVIDER" } }),
    );
    render(<FeatureSettings />);

    expect(await screen.findByText(/runs on an AWS Lambda MicroVM/)).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Instabox" })).toBeNull();
    expect(screen.queryByLabelText("Sandbox host")).toBeNull();
  });
});
