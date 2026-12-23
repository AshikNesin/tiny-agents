export const DEFAULT_TIME_ZONE = "Asia/Kolkata";

const formats = new Map<string, Intl.DateTimeFormat>();

function cached(key: string, make: () => Intl.DateTimeFormat): Intl.DateTimeFormat {
  let format = formats.get(key);
  if (!format) {
    format = make();
    formats.set(key, format);
  }
  return format;
}

const ZONE_LOCALES = ["en-GB", "en-US", "en-IN"] as const;
const NUMERIC_ZONE = /^(GMT|UTC)[+-]/;

export function zoneName(date: Date, timeZone: string): string {
  let fallback = "";
  for (const locale of ZONE_LOCALES) {
    const name =
      cached(
        `zone:${locale}:${timeZone}`,
        () => new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "short" }),
      )
        .formatToParts(date)
        .find((part) => part.type === "timeZoneName")?.value ?? "";
    if (name && !NUMERIC_ZONE.test(name)) return name;
    fallback ||= name;
  }
  return fallback;
}

export function formatIn(value: Date | string | number, timeZone: string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const stamp = cached(
    `stamp:${timeZone}`,
    () =>
      new Intl.DateTimeFormat("en-GB", {
        timeZone,
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }),
  ).format(date);
  return `${stamp} ${zoneName(date, timeZone)}`;
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const ZONE_ALIASES: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "Pacific/Truk": "Pacific/Chuuk",
};

export function canonicalTimeZone(zone: string): string {
  return ZONE_ALIASES[zone] ?? zone;
}
