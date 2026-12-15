/**
 * @vitest-environment jsdom
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { ShellProvider } from "@groot/shell/lib/shell-config";
import { PageHeader } from "@groot/shell/components/layout/PageHeader";

function mount(header: React.ReactNode) {
  render(
    <MemoryRouter>
      <ShellProvider config={{ navButton: <button type="button">Open menu</button> }}>
        {header}
      </ShellProvider>
    </MemoryRouter>,
  );
}

describe("PageHeader", () => {
  it("shows the menu button on a top-level page", () => {
    mount(<PageHeader title="Vault" />);
    expect(screen.getByRole("button", { name: "Open menu" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Vault", level: 1 })).toBeTruthy();
  });

  it("shows Back instead of the menu button on a detail page", () => {
    mount(<PageHeader title="New login" back={{ to: "/vault", label: "Back" }} />);
    expect(screen.queryByRole("button", { name: "Open menu" })).toBeNull();
    expect(screen.getByRole("link", { name: "Back" }).getAttribute("href")).toBe("/vault");
  });
});
