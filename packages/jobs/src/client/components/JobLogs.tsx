import { Section } from "@groot/shell/components/layout/Section";
import { formatLocaleDateTime } from "@groot/shell/lib/utils";
import type { JobLog } from "@groot/jobs/client/types";
import { Console } from "console-feed";

export function JobLogs({ logs }: { logs: JobLog[] }) {
  return (
    <Section title="Logs">
      <div className="max-h-[400px] overflow-hidden overflow-y-auto rounded-lg border border-border">
        {logs.length === 0 ? (
          <div className="p-3 text-xs text-muted-foreground">No logs available</div>
        ) : (
          <Console
            logs={logs.map((log) => ({
              id: log.id.toString(),
              method: (log.level === "fatal" ? "error" : log.level) as
                | "log"
                | "warn"
                | "error"
                | "info"
                | "debug",
              data: [
                `[${formatLocaleDateTime(log.timestamp)}]`,
                log.message,
                ...(log.data && Object.keys(log.data as object).length > 0 ? [log.data] : []),
              ],
            }))}
            variant="light"
          />
        )}
      </div>
    </Section>
  );
}
