/** Field-level messages keyed by form field name, in the order fields appear. */
export type FieldErrors = Record<string, string>;

/** State returned by console Server Actions used with `useActionState`. */
export type FormState = {
  errors?: FieldErrors;
  /** Submitted values, echoed back so the form keeps what the editor typed. */
  values?: Record<string, string | string[]>;
  /** Changes on every submission so forms re-mount with the echoed values. */
  submission?: number;
  /** Confirmation of a successful change, announced as a status message. */
  notice?: string;
};

export function succeeded(notice: string): FormState {
  return { notice, submission: Date.now() };
}

export function formValues(formData: FormData): Record<string, string | string[]> {
  const values: Record<string, string | string[]> = {};
  for (const key of new Set(formData.keys())) {
    if (key.startsWith("$ACTION")) continue;
    const all = formData.getAll(key).filter((value): value is string => typeof value === "string");
    values[key] = all.length > 1 ? all : (all[0] ?? "");
  }
  return values;
}

export function stringValue(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export function failed(formData: FormData, errors: FieldErrors): FormState {
  return { errors, values: formValues(formData), submission: Date.now() };
}
