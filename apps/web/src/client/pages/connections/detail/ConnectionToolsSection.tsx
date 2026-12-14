import { Link } from "react-router-dom";
import { cn } from "@groot/ui/lib/utils";
import { Switch } from "@groot/ui/switch";
import { Section } from "@groot/shell/components/layout/Section";
import type { Connection } from "../../../../shared/api/connections";
import { rowClass, rowsClass } from "../../../components/library";

function toolsMeta(tools: Connection["tools"]): string {
  const count = tools.length === 1 ? "1 tool" : `${tools.length} tools`;
  const off = tools.filter((tool) => !tool.enabled).length;
  return off === 0 ? count : `${count} · ${off} off`;
}

function toolsEmptyDescription(connection: Connection): string {
  switch (connection.status) {
    case "connecting":
      return "Tools will appear once the server responds.";
    case "needs_auth":
      return "Sign in to load this server's tools.";
    case "error":
      return "Tools couldn't be loaded. Try reconnecting.";
    default:
      return "This server exposes no tools.";
  }
}

export function ConnectionToolsSection({
  id,
  connection,
  onToggleTool,
}: {
  id: string;
  connection: Connection;
  onToggleTool: (serverName: string, enabled: boolean) => void;
}) {
  return (
    <Section title="Tools" meta={toolsMeta(connection.tools)}>
      {connection.tools.length === 0 ? (
        <p className="text-sm text-muted-foreground">{toolsEmptyDescription(connection)}</p>
      ) : (
        <ul role="list" className={rowsClass}>
          {connection.tools.map((tool) => (
            <li key={tool.name} className={cn(rowClass, "py-0 pl-0")}>
              <Link
                to={`/connections/${id}/tools/${encodeURIComponent(tool.serverName)}`}
                className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-2"
              >
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "truncate text-sm",
                      tool.enabled ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {tool.label}
                  </p>
                  {tool.description && (
                    <p className="truncate text-xs text-muted-foreground">{tool.description}</p>
                  )}
                </div>
                {tool.readOnly && (
                  <span className="shrink-0 text-xs text-muted-foreground/70">read-only</span>
                )}
              </Link>
              <Switch
                checked={tool.enabled}
                onCheckedChange={(checked) => onToggleTool(tool.serverName, checked)}
                aria-label={`Let bots use ${tool.label}`}
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
