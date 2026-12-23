import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";
import userEvent from "@testing-library/user-event";
import { ConnectionStatusCard } from "../../../apps/web/src/core-plugins/connections/web/detail/ConnectionStatusCard";
import type { Connection } from "../../../apps/web/src/core-plugins/connections/contract";
import { FIXED_NOW } from "../../test-clock";

function connection(partial: Partial<Connection>): Connection {
  return {
    id: "c1",
    name: "Executor.sh",
    slug: "executor",
    url: "https://mcp.example.test/mcp",
    transport: "streamable-http",
    authType: "oauth",
    headerName: null,
    hasSecret: false,
    secretRef: null,
    tools: [],
    allBots: false,
    botIds: [],
    status: "connected",
    createdAt: new Date(FIXED_NOW).toISOString(),
    ...partial,
  };
}

const handlers = () => ({
  onSignIn: vi.fn(),
  onUseSignIn: vi.fn(),
  onReconnect: vi.fn(),
  onEdit: vi.fn(),
});

function mount(value: Connection, on = handlers()) {
  render(<ConnectionStatusCard connection={value} busy={false} {...on} />);
  return on;
}

describe("ConnectionStatusCard", () => {
  it("offers only Sign in when the saved sign-in can't be read", () => {
    mount(
      connection({
        status: "needs_auth",
        error: "The saved sign-in can't be read anymore. Sign in again.",
      }),
    );
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
  });

  it("says a 401 means sign-in, and Use sign-in is the one fix", async () => {
    const on = mount(
      connection({
        authType: "none",
        status: "error",
        error: "SSE error: Non-200 status code (401)",
      }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("This server wants you to sign in");
    expect(screen.queryByRole("button", { name: "Reconnect" })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Use sign-in" }));
    expect(on.onUseSignIn).toHaveBeenCalledOnce();
  });

  it("names the host it can't reach and leads to Edit", async () => {
    const on = mount(
      connection({
        url: "http://localhost:1/mcp",
        status: "error",
        error: "fetch failed: bad port",
      }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Can't reach localhost:1. Check the address",
    );
    const edits = screen.getAllByRole("button", { name: "Edit" });
    expect(edits).toHaveLength(1);
    await userEvent.setup().click(edits[0]!);
    expect(on.onEdit).toHaveBeenCalledOnce();
  });

  it("shows no problem and offers Edit and Reconnect while connected", () => {
    mount(connection({ status: "connected" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reconnect" })).toBeTruthy();
  });

  it("describes Authorization header connections as API key (Bearer token) and others as Custom header", () => {
    const { rerender } = render(
      <ConnectionStatusCard
        connection={connection({ authType: "header", headerName: "Authorization" })}
        busy={false}
        {...handlers()}
      />,
    );
    expect(screen.getByText(/API key \(Bearer token\)/)).toBeTruthy();

    rerender(
      <ConnectionStatusCard
        connection={connection({ authType: "header", headerName: "x-api-key" })}
        busy={false}
        {...handlers()}
      />,
    );
    expect(screen.getByText(/Custom header \(x-api-key\)/)).toBeTruthy();
  });
});
