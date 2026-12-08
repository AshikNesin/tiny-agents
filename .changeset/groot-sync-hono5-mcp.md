---
"tiny-agents": minor
---

chore(groot): sync groot from b176128 to e048e14 (Hono 5, MCP server, folder ZIP)

Pulls in groot's changes since the last sync: the remote MCP server with OAuth
2.1 and API keys, storage folder ZIP download, React Doctor fixes, and Hono
4.13 → 5.0. The app mounts `createMcpRoutes` at the root and the MCP account
routes under `/api/v1/mcp`, and adds the `/connect` consent page under the
guest gate, outside the app shell. The app's MCP server registers `whoami`;
groot's todo tools are not carried over, since tiny-agents has tasks, not
todos. File view and download keep going through the server endpoint, not blob
URLs; only the folder ZIP is saved from a blob, so a refused ZIP shows the
server's error. Migration `0043` adds `api_keys`, `oauth_clients` and
`oauth_grants`.
