/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vite-plus/test";
import { ConfirmProvider } from "@groot/ui/primitives";
import { OwnChromeSettings } from "@/components/OwnChromeSettings";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

it("lists the copied logins, and removes one the owner confirms", async () => {
  const user = userEvent.setup();
  const api = fakeApi();
  let logins = [{ site: "github.com", copiedAt: "2026-12-11T10:00:00.000Z" }];
  api.get("/own-chrome", () => []);
  api.get("/own-chrome/logins", () => logins);
  api.delete("/own-chrome/logins/:site", () => {
    logins = [];
    return { deleted: true };
  });
  render(
    <ConfirmProvider>
      <OwnChromeSettings />
    </ConfirmProvider>,
    { wrapper: AppQueryProvider },
  );
  await user.click(await screen.findByRole("button", { name: "Remove the copy of github.com" }));
  await user.click(await screen.findByRole("button", { name: "Remove" }));
  await waitFor(() => expect(screen.getByText("No logins copied")).toBeInTheDocument());
});
