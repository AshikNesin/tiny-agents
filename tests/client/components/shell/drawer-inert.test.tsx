import React from "react";
import { act, render as renderBare, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { AppSidebar } from "@/components/shell/AppSidebar";
import { useBotsStore } from "@/store/bots";
import { useUiStore } from "@/store/ui";
import { fakeApi } from "../../fakes/api";
import { AppQueryProvider } from "../../query-provider";
import { signedInAs } from "../../fakes/viewer";

function widthIs(desktop: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("min-width") ? desktop : !desktop,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  }));
}

function renderSidebar() {
  return renderBare(
    <ConfirmProvider>
      <MemoryRouter initialEntries={["/tasks"]}>
        <Routes>
          <Route path="/tasks" element={<AppSidebar />} />
        </Routes>
      </MemoryRouter>
    </ConfirmProvider>,
    { wrapper: AppQueryProvider },
  );
}

const sidebar = () => screen.getByRole("complementary", { name: "Sidebar", hidden: true });

beforeEach(() => {
  signedInAs(fakeApi(), "owner");
  useBotsStore.setState({ bots: [] });
  useUiStore.setState({ mobileOpen: false });
});

describe("the phone drawer", () => {
  it("keeps keyboard focus out of the drawer while it is closed offscreen", () => {
    widthIs(false);
    renderSidebar();
    expect(sidebar()).toHaveAttribute("inert");
  });

  it("takes focus again once the drawer opens", () => {
    widthIs(false);
    renderSidebar();
    act(() => useUiStore.getState().setMobileOpen(true));
    expect(sidebar()).not.toHaveAttribute("inert");
  });

  it("is never inert on a desktop, where the sidebar is always on screen", () => {
    widthIs(true);
    renderSidebar();
    expect(sidebar()).not.toHaveAttribute("inert");
  });
});
