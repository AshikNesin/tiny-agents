/**
 * @vitest-environment jsdom
 *
 * Settings → Tools: keys and limits that were env variables. A saved key is
 * never shown back, and a value the server environment sets is read-only.
 */
import React from "react";
import { render as renderBare, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { ToolSetupSettings } from "@/components/ToolSetupSettings";
import { fakeApi } from "../fakes/api";
import {
  OPTION_KEYS,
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

beforeEach(() => {
  api = fakeApi();
});

describe("ToolSetupSettings", () => {
  it("saves a key and then shows it only as saved", async () => {
    let state = data();
    api.get("/options", () => state);
    const saved: unknown[] = [];
    api.put("/options/:key", (request) => {
      saved.push([request.params.key, request.body]);
      state = data({ tinyfishApiKey: { set: true } });
      return state;
    });
    render(<ToolSetupSettings />);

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
    render(<ToolSetupSettings />);

    const field = (await screen.findByLabelText("Browser language")) as HTMLInputElement;
    expect(field.value).toBe("de-DE");
    expect(field.disabled).toBe(true);
    expect(screen.getByText("Set in the server environment as BROWSER_LOCALE.")).toBeTruthy();
  });
});
