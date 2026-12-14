import type { Connection } from "../../../../shared/api/connections";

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
