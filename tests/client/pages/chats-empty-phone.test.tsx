/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ChatWorkspace } from "@/pages/chats/ChatsLayout";
import { useBotsStore } from "@/store/bots";
import { useUiStore } from "@/store/ui";
import { fakeApi } from "../fakes/api";
import { signedInAs } from "../fakes/viewer";
import { AppQueryProvider } from "../query-provider";

function mountEmpty() {
  useBotsStore.setState({ bots: [], loading: false });
  useUiStore.setState({ mobileOpen: false, botDialogOpen: false });
  signedInAs(fakeApi(), "owner");
  render(
    <MemoryRouter initialEntries={["/chats"]}>
      <Routes>
        <Route path="/chats" element={<ChatWorkspace />} />
      </Routes>
    </MemoryRouter>,
    { wrapper: AppQueryProvider },
  );
}

describe("Chats with no bots yet", () => {
  it("opens the new-bot dialog from the empty state", async () => {
    mountEmpty();
    expect(screen.getByText("No bots yet")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Create your first bot" }));
    expect(useUiStore.getState().botDialogOpen).toBe(true);
  });

  it("still offers the menu button, so the rest of the app is reachable", async () => {
    mountEmpty();
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    expect(useUiStore.getState().mobileOpen).toBe(true);
  });
});
