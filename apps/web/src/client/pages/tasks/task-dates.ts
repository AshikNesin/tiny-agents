function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function formatDue(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const allDay =
    (d.getHours() === 23 && d.getMinutes() === 59) || (!d.getHours() && !d.getMinutes());
  const days = Math.round((startOfLocalDay(d) - startOfLocalDay(now)) / 86_400_000);
  const day =
    days === 0
      ? "Today"
      : days === 1
        ? "Tomorrow"
        : days === -1
          ? "Yesterday"
          : d.toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
              ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
            });
  if (allDay) return day;
  return `${day}, ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
