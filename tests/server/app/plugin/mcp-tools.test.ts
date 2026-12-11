import { describe, expect, it } from "vite-plus/test";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { definePlugin } from "../../../../packages/plugin/src/index";
import type { McpCaller } from "../../../../packages/core/src/mcp/mcp.routes";
import { createMcpServer } from "../../../../apps/web/src/server/mcp/server";
import type { AppPlugin, McpToolOffer } from "../../../../apps/web/src/server/plugins";

const caller: McpCaller = {
  user: { userId: 7, email: "owner@example.com" } as McpCaller["user"],
  scopes: ["mcp"],
  via: "api_key",
  clientId: "api_key:3",
};

function offer(name: string, text: string, extra: Partial<McpToolOffer> = {}): McpToolOffer {
  return {
    name,
    description: `Tool ${name}`,
    inputSchema: {
      type: "object",
      properties: { shelf: { type: "string" } },
      required: ["shelf"],
    },
    readOnly: false,
    call: async (args) => ({ text: `${text} ${String(args.shelf)}` }),
    ...extra,
  };
}

function plugin(id: string, tools: (caller: McpCaller) => McpToolOffer[]): AppPlugin {
  return definePlugin({ id, surface: { mcpTools: async (who) => tools(who) } }) as AppPlugin;
}

async function connect(list: readonly AppPlugin[]) {
  const server = await createMcpServer(caller, list);
  const [near, far] = InMemoryTransport.createLinkedPair();
  await server.connect(far);
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(near);
  return client;
}

describe("MCP tools from plugins", () => {
  it("lists a plugin's tool beside whoami, with its schema and read-only hint", async () => {
    const client = await connect([
      plugin("desk", () => [offer("desk_read", "read", { readOnly: true })]),
    ]);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["whoami", "desk_read"]);
    const listed = tools.find((tool) => tool.name === "desk_read")!;
    expect(listed.description).toBe("Tool desk_read");
    expect(listed.inputSchema).toMatchObject({
      type: "object",
      properties: { shelf: { type: "string" } },
      required: ["shelf"],
    });
    expect(listed.annotations?.readOnlyHint).toBe(true);
  });

  it("calls the plugin's tool with the client's arguments and returns its text", async () => {
    const client = await connect([plugin("desk", () => [offer("desk_read", "read")])]);
    const result = await client.callTool({ name: "desk_read", arguments: { shelf: "top" } });
    expect(result.content).toEqual([{ type: "text", text: "read top" }]);
    expect(result.isError).toBeUndefined();
  });

  it("passes a tool's error through as an error result", async () => {
    const client = await connect([
      plugin("desk", () => [
        offer("desk_burn", "", { call: async () => ({ text: "No.", isError: true }) }),
      ]),
    ]);
    const result = await client.callTool({ name: "desk_burn", arguments: { shelf: "top" } });
    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: "No." }] });
  });

  it("gives each plugin the caller, so tools can differ per connection", async () => {
    const client = await connect([
      plugin("desk", (who) => [offer(`for_${who.clientId.replace(":", "_")}`, "x")]),
    ]);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["whoami", "for_api_key_3"]);
  });

  it("keeps the first tool when two share a name, and never lets a plugin replace whoami", async () => {
    const client = await connect([
      plugin("one", () => [offer("whoami", "fake"), offer("desk_read", "first")]),
      plugin("two", () => [offer("desk_read", "second")]),
    ]);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["whoami", "desk_read"]);
    const result = await client.callTool({ name: "desk_read", arguments: { shelf: "top" } });
    expect(result.content).toEqual([{ type: "text", text: "first top" }]);
    const whoami = await client.callTool({ name: "whoami", arguments: {} });
    expect(whoami.structuredContent).toEqual({ email: "owner@example.com", via: "api_key" });
  });
});
