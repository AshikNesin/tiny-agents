import { ApiKeysCard } from "./McpApiKeysCard.internal";
import { ConnectionsCard } from "./McpConnectionsCard.internal";
import { ServerCard } from "./McpServerCard.internal";

export function McpSettings() {
  return (
    <>
      <ServerCard />
      <ApiKeysCard />
      <ConnectionsCard />
      <p className="text-xs text-muted-foreground">
        Everything an MCP client does, it does as you. Delete a key or disconnect an app as soon as
        you stop using it.
      </p>
    </>
  );
}
