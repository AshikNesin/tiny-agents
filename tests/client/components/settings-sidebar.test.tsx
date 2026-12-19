/**
 * @vitest-environment jsdom
 *
 * Settings sidebar focus: opening a settings page directly puts keyboard
 * focus on that page's row, even though the owner's rows only appear once
 * the viewer has loaded.
 */
import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { SettingsSidebar } from "@/components/shell/SettingsSidebar";
import { fakeApi } from "../fakes/api";
import { signedInAs, viewerLoaded } from "../fakes/viewer";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
  signedInAs(api, "owner");
});

it("focuses the open page's row, not Account, when an owner-only page is opened directly", async () => {
  render(
    <MemoryRouter initialEntries={["/settings/models"]}>
      <SettingsSidebar />
    </MemoryRouter>,
    { wrapper: AppQueryProvider },
  );
  await viewerLoaded(api);

  const models = await screen.findByRole("link", { name: "Models" });
  await waitFor(() => expect(document.activeElement).toBe(models));
  expect(screen.getByRole("link", { name: "Account" })).not.toBe(document.activeElement);
});
