import { Skeleton } from "@groot/ui/loading-skeleton";
import { cn } from "@groot/ui/lib/utils";
import { monoClass } from "@groot/ui/typography";
import { QueryView, usePageQuery } from "@groot/shell/lib/query-view";
import { mcpAccountApi } from "@groot/shell/services/mcp";
import { CopyButton } from "./CopyButton.internal";
import { Section } from "./layout/Section";

const SERVER_KEY = ["mcp", "server"] as const;

export function ServerCard() {
  const server = usePageQuery({ queryKey: SERVER_KEY, queryFn: () => mcpAccountApi.server() });
  return (
    <Section
      title="MCP server"
      description="Add this URL to an MCP client (Claude, ChatGPT, Cursor, VS Code…). Clients that support OAuth sign you in through this app; others take an API key."
    >
      <QueryView
        query={server}
        loading={<Skeleton className="h-8 w-full rounded-lg" />}
        subject="the server URL"
        compact
      >
        {({ url }) => (
          <div className="flex items-center gap-2">
            <code
              className={cn(monoClass, "min-w-0 flex-1 rounded-lg bg-muted px-2.5 py-1.5 truncate")}
            >
              {url}
            </code>
            <CopyButton value={url} label="Copy MCP server URL" />
          </div>
        )}
      </QueryView>
    </Section>
  );
}
