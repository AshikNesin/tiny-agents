import dayjs from "dayjs";

export function formatDayDivider(epochMs: number): string {
  const date = dayjs(epochMs);
  const dayDiff = dayjs().startOf("day").diff(date.startOf("day"), "day");
  if (dayDiff === 0) return "Today";
  if (dayDiff === 1) return "Yesterday";
  if (dayDiff < 7) return date.toDate().toLocaleDateString(undefined, { weekday: "long" });
  return date.toDate().toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
