/**
 * @vitest-environment jsdom
 *
 * Settings → Backup: the download asks the owner to confirm it's them, then
 * sends the step-up token with the request.
 */
import React from "react";
import { render as renderBare, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { BackupSettings } from "../../../apps/web/src/core-plugins/backup/web/BackupSettings";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: AppQueryProvider });

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("BackupSettings", () => {
  it("confirms it's you, then downloads with the step-up token", async () => {
    api.post("/vault/step-up", () => ({ token: "step-up-token", expiresAt: Date.now() + 300_000 }));
    api.post("/backup", () => ({ zip: true }));
    render(<BackupSettings />);

    await userEvent.click(screen.getByRole("button", { name: "Download backup" }));
    await userEvent.type(await screen.findByLabelText("Password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await vi.waitFor(() => expect(api.sent("POST", "/backup")).toHaveLength(1));
    expect(api.sent("POST", "/backup")[0]!.headers.get("X-Vault-Step-Up")).toBe("step-up-token");
  });
});
