// Editors work in UK time. These helpers convert between instants and the
// Europe/London wall-clock values used by `<input type="date">` and
// `<input type="datetime-local">`, accounting for GMT/BST.
const TIME_ZONE = "Europe/London";

const partsFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function londonParts(instant: Date): Record<"year" | "month" | "day" | "hour" | "minute" | "second", number> {
  const parts = Object.fromEntries(partsFormat.formatToParts(instant).map((part) => [part.type, part.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

const pad = (value: number) => String(value).padStart(2, "0");

/** The London calendar date of an instant as `YYYY-MM-DD`. */
export function londonDate(instant: Date = new Date()): string {
  const { year, month, day } = londonParts(instant);
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** An instant as a London `YYYY-MM-DDTHH:mm` value for `<input type="datetime-local">`. */
export function instantToLondonLocal(instant: Date): string {
  const { hour, minute } = londonParts(instant);
  return `${londonDate(instant)}T${pad(hour)}:${pad(minute)}`;
}

/** Whether `value` is a real `YYYY-MM-DD` calendar date. */
export function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * Reads a London wall-clock `YYYY-MM-DDTHH:mm` value as an instant. During the
 * autumn overlap the earlier (BST) instant is used. Returns null if invalid.
 */
export function londonLocalToInstant(value: string): Date | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match || !isCalendarDate(match[1]!)) return null;
  const [hour, minute] = [Number(match[2]), Number(match[3])];
  if (hour > 23 || minute > 59) return null;
  const wallClockAsUtc = Date.parse(`${match[1]}T${match[2]}:${match[3]}:00Z`);
  // London is UTC+0 or UTC+1; try the larger offset first so overlaps resolve to BST.
  for (const offsetHours of [1, 0]) {
    const candidate = new Date(wallClockAsUtc - offsetHours * 3_600_000);
    if (instantToLondonLocal(candidate) === value.trim()) return candidate;
  }
  // A time skipped by the spring-forward change: read it as GMT.
  return new Date(wallClockAsUtc);
}

/** The exclusive upper bound (next day 00:00 Europe/London) for an inclusive London `YYYY-MM-DD` date. */
export function londonEndOfDateExclusive(date: string): Date | null {
  if (!isCalendarDate(date)) return null;
  const [y, m, d] = date.split("-").map(Number);
  const nextDay = new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
  return londonLocalToInstant(`${nextDay}T00:00`);
}
