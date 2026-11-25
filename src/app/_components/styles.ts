export const fieldClass =
  "block min-h-11 w-full rounded border-2 border-slate-600 bg-white px-3 py-2 text-base aria-invalid:border-red-700";
export const inputClass = `mt-1 ${fieldClass}`;
export const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded bg-brand-700 px-5 py-2 font-semibold text-white hover:bg-brand-800";
export const linkClass = "font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800";

export const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/London",
});

/** A text label naming what something is (e.g. "Bundle"), never conveyed by colour alone. */
export const typeLabelClass =
  "inline-block rounded border border-slate-700 bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-900";
