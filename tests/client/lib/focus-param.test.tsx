import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vite-plus/test";
import { useFocusParam } from "@/lib/focus-param";

function Page() {
  useFocusParam();
  const { search } = useLocation();
  return (
    <>
      <span data-testid="search">{search || "none"}</span>
      <div data-waiting="approval:4">
        <button>Approve</button>
      </div>
    </>
  );
}

const open = (search: string) =>
  render(
    <MemoryRouter initialEntries={[`/chats/chief${search}`]}>
      <Page />
    </MemoryRouter>,
  );

describe("a link that points at a wait", () => {
  it("puts the keyboard on the waiting card and drops the focus from the address", async () => {
    open("?focus=approval%3A4");
    await waitFor(() => expect(screen.getByTestId("search").textContent).toBe("none"));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Approve" }));
  });

  it("drops a focus it does not know and moves nothing", async () => {
    open("?focus=message%3A4&tab=files");
    await waitFor(() => expect(screen.getByTestId("search").textContent).toBe("?tab=files"));
    expect(document.activeElement).toBe(document.body);
  });
});
