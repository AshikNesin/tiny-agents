import dayjs from "dayjs";

export function formatDue(iso: string): string {
  const d = dayjs(iso);
  const now = dayjs();
  const allDay = (d.hour() === 23 && d.minute() === 59) || (d.hour() === 0 && d.minute() === 0);
  const days = d.startOf("day").diff(now.startOf("day"), "day");
  const day =
    days === 0
      ? "Today"
      : days === 1
        ? "Tomorrow"
        : days === -1
          ? "Yesterday"
          : d.toDate().toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
              ...(d.year() === now.year() ? {} : { year: "numeric" }),
            });
  if (allDay) return day;
  return `${day}, ${d.toDate().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  return dayjs(iso).format("YYYY-MM-DDTHH:mm");
}
