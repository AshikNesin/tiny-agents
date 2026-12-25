import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { GrootUIProvider } from "@groot/ui/provider";
import { AddConnectionDialog } from "../../../apps/web/src/core-plugins/connections/web/AddConnectionDialog";
import { StepUpProvider } from "@/components/vault/StepUp";
import { vaultApi } from "@/lib/vault-api";
import type { Connection } from "../../../apps/web/src/core-plugins/connections/contract";
import type { StepUpToken } from "../../../apps/web/src/shared/api/vault";
import { FIXED_NOW } from "../../test-clock";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

const STEP_UP: StepUpToken = {
  token: "step-up-token",
  expiresAt: Date.parse(FIXED_NOW) + 10 * 60_000,
};

function connection(partial: Partial<Connection> = {}): Connection {
  return {
    id: "c1",
    name: "Docs",
    slug: "docs",
    url: "https://mcp.example.com/mcp",
    transport: "streamable-http",
    authType: "none",
    headerName: null,
    hasSecret: false,
    secretRef: null,
    tools: [],
    allBots: true,
    botIds: [],
    status: "connected",
    createdAt: FIXED_NOW,
    ...partial,
  };
}

function mount(props: Partial<React.ComponentProps<typeof AddConnectionDialog>> = {}) {
  const onCreated = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <AppQueryProvider>
      <GrootUIProvider>
        <StepUpProvider>
          <AddConnectionDialog open onOpenChange={onOpenChange} onCreated={onCreated} {...props} />
        </StepUpProvider>
      </GrootUIProvider>
    </AppQueryProvider>,
  );
  return { onCreated, onOpenChange };
}

async function pickAuth(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole("combobox", { name: "Authentication type" }));
  await user.click(await screen.findByRole("option", { name: label }));
}

describe("AddConnectionDialog", () => {
  beforeEach(() => {
    api = fakeApi();
    vaultApi.forgetStepUp();
  });

  afterEach(() => {
    vaultApi.forgetStepUp();
  });

  it("creates an API key connection with Authorization Bearer prefix and does not double-prefix", async () => {
    api.post("/connections", (request) => connection({ ...(request.body as Partial<Connection>) }));
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();

    await user.type(await screen.findByLabelText("Name"), "Tiny");
    await user.type(screen.getByLabelText("URL"), "https://tiny.example.com/mcp");
    await pickAuth(user, "API key (Bearer token)");
    await user.type(screen.getByLabelText("API key"), "sk-raw-123");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.sent("POST", "/connections")).toHaveLength(1));
    expect(api.sent("POST", "/connections")[0]!.body).toEqual({
      name: "Tiny",
      url: "https://tiny.example.com/mcp",
      authType: "header",
      headerName: "Authorization",
      secret: "Bearer sk-raw-123",
    });
  });

  it("preserves an existing case-insensitive Bearer prefix without duplicating it", async () => {
    api.post("/connections", (request) => connection({ ...(request.body as Partial<Connection>) }));
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();

    await user.type(await screen.findByLabelText("Name"), "Prefixed");
    await user.type(screen.getByLabelText("URL"), "https://tiny.example.com/mcp");
    await pickAuth(user, "API key (Bearer token)");
    await user.type(screen.getByLabelText("API key"), "bearer   sk-already-456");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.sent("POST", "/connections")).toHaveLength(1));
    expect(api.sent("POST", "/connections")[0]!.body).toEqual({
      name: "Prefixed",
      url: "https://tiny.example.com/mcp",
      authType: "header",
      headerName: "Authorization",
      secret: "Bearer sk-already-456",
    });
  });

  it("tests connections with Authorization Bearer in API key mode and custom headers in Custom header mode", async () => {
    api.post("/connections/test", () => ({
      transport: "streamable-http",
      tools: [{ name: "echo", label: "Echo", description: "Echo", readOnly: true }],
    }));
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();

    await user.type(await screen.findByLabelText("URL"), "https://tiny.example.com/mcp");
    await pickAuth(user, "API key (Bearer token)");
    await user.type(screen.getByLabelText("API key"), "sk-test-789");
    await user.click(screen.getByRole("button", { name: "Test connection" }));

    expect(await screen.findByText(/1 tool found/)).toBeInTheDocument();
    expect(api.sent("POST", "/connections/test")[0]!.body).toEqual({
      url: "https://tiny.example.com/mcp",
      headerName: "Authorization",
      secret: "Bearer sk-test-789",
    });

    await pickAuth(user, "Custom header");
    const headerInput = screen.getByLabelText("Header name");
    await user.clear(headerInput);
    await user.type(headerInput, "X-Custom-Token");
    const secretInput = screen.getByLabelText("Secret");
    await user.clear(secretInput);
    await user.type(secretInput, "raw-custom-value");
    await user.click(screen.getByRole("button", { name: "Test connection" }));

    await waitFor(() => expect(api.sent("POST", "/connections/test")).toHaveLength(2));
    expect(api.sent("POST", "/connections/test")[1]!.body).toEqual({
      url: "https://tiny.example.com/mcp",
      headerName: "X-Custom-Token",
      secret: "raw-custom-value",
    });
  });

  it("switches a none connection to API key (Bearer token) in edit mode without step-up", async () => {
    api.patch("/connections/:id", (request) =>
      connection({ ...(request.body as Partial<Connection>), hasSecret: true }),
    );
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const { onCreated } = mount({ connection: connection({ authType: "none" }) });

    await pickAuth(user, "API key (Bearer token)");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter an API key")).toBeInTheDocument();
    expect(api.sent("PATCH", "/connections/c1")).toEqual([]);

    await user.type(screen.getByLabelText("API key"), "sk-switched");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(api.sent("PATCH", "/connections/c1")[0]!.body).toEqual({
      authType: "header",
      headerName: "Authorization",
      secret: "Bearer sk-switched",
    });
  });

  it("switches an oauth connection to Custom header in edit mode", async () => {
    api.patch("/connections/:id", (request) =>
      connection({ ...(request.body as Partial<Connection>), hasSecret: true }),
    );
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const { onCreated } = mount({ connection: connection({ authType: "oauth" }) });

    await pickAuth(user, "Custom header");
    const headerInput = screen.getByLabelText("Header name");
    await user.clear(headerInput);
    await user.type(headerInput, "x-service-key");
    await user.type(screen.getByLabelText("Secret"), "svc-123");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(api.sent("PATCH", "/connections/c1")[0]!.body).toEqual({
      authType: "header",
      headerName: "x-service-key",
      secret: "svc-123",
    });
  });

  it("opens an existing Authorization header connection in API key mode and keeps its saved key when blank", async () => {
    api.patch("/connections/:id", (request) =>
      connection({
        authType: "header",
        headerName: "authorization",
        hasSecret: true,
        ...(request.body as Partial<Connection>),
      }),
    );
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const { onCreated } = mount({
      connection: connection({
        authType: "header",
        headerName: "authorization",
        hasSecret: true,
      }),
    });

    expect(screen.getByLabelText("API key")).toHaveAttribute(
      "placeholder",
      "Leave blank to keep the saved key",
    );
    expect(screen.queryByLabelText("Header name")).not.toBeInTheDocument();

    const name = screen.getByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Docs v2");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(api.sent("PATCH", "/connections/c1")[0]!.body).toEqual({ name: "Docs v2" });
  });

  it("requires a new key and step-up when moving a header connection to another host", async () => {
    api.post("/vault/step-up", () => STEP_UP);
    api.patch("/connections/:id", (request) =>
      connection({
        authType: "header",
        headerName: "Authorization",
        hasSecret: true,
        ...(request.body as Partial<Connection>),
      }),
    );
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const { onCreated } = mount({
      connection: connection({
        authType: "header",
        headerName: "Authorization",
        hasSecret: true,
      }),
    });

    const url = await screen.findByLabelText("URL");
    await user.clear(url);
    await user.type(url, "https://other.example.com/mcp");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter an API key")).toBeInTheDocument();
    expect(api.sent("PATCH", "/connections/c1")).toEqual([]);

    await user.type(screen.getByLabelText("API key"), "sk-other-host");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await user.type(await screen.findByLabelText("Password"), "correct horse");
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    const [request] = api.sent("PATCH", "/connections/c1");
    expect(request!.headers.get("X-Vault-Step-Up")).toBe("step-up-token");
    expect(request!.body).toEqual({
      url: "https://other.example.com/mcp",
      secret: "Bearer sk-other-host",
    });
  });

  it("opens a custom header connection in Custom header mode and requires a new key when switching to API key mode", async () => {
    api.patch("/connections/:id", (request) =>
      connection({
        authType: "header",
        headerName: "Authorization",
        hasSecret: true,
        ...(request.body as Partial<Connection>),
      }),
    );
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const { onCreated } = mount({
      connection: connection({
        authType: "header",
        headerName: "x-api-key",
        hasSecret: true,
      }),
    });

    expect(screen.getByLabelText("Header name")).toHaveValue("x-api-key");
    expect(screen.getByLabelText("Secret")).toHaveAttribute(
      "placeholder",
      "Leave blank to keep the saved key",
    );

    await pickAuth(user, "API key (Bearer token)");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter an API key")).toBeInTheDocument();
    expect(api.sent("PATCH", "/connections/c1")).toEqual([]);

    await user.type(screen.getByLabelText("API key"), "sk-converted");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(api.sent("PATCH", "/connections/c1")[0]!.body).toEqual({
      headerName: "Authorization",
      secret: "Bearer sk-converted",
    });
  });
});
