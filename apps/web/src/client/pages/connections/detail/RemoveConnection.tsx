import { Trash2 } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Card, CardContent } from "@groot/ui/card";
import { Section } from "@groot/shell/components/layout/Section";
import type { Connection } from "../../../../shared/api/connections";

export function ConnectionDangerZone({
  connection,
  removing,
  onRemove,
}: {
  connection: Connection;
  removing: boolean;
  onRemove: () => void;
}) {
  return (
    <Section title="Danger zone">
      <Card size="sm">
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">Remove connection</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {connection.botIds.length === 0
                ? "Removes the server and its cached tools."
                : connection.botIds.length === 1
                  ? "1 bot will lose these tools."
                  : `${connection.botIds.length} bots will lose these tools.`}
            </p>
          </div>
          <Button variant="destructive" onClick={onRemove} disabled={removing}>
            <Trash2 className="size-4" />
            Remove
          </Button>
        </CardContent>
      </Card>
    </Section>
  );
}

export function removeConnectionWarning(connection: Connection): string {
  const count = connection.botIds.length;
  const lose =
    count === 0
      ? ""
      : count === 1
        ? "1 bot will lose these tools. "
        : `${count} bots will lose these tools. `;
  return `${lose}"${connection.name}" will be permanently removed.`;
}
