const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "Europe/London",
});

/** An instant in UK time, or the fallback text when there isn't one. */
export function DateTime({ value, fallback = "Not recorded" }: { value: Date | null; fallback?: string }) {
  return value ? <time dateTime={value.toISOString()}>{dateTimeFormat.format(value)}</time> : <>{fallback}</>;
}
