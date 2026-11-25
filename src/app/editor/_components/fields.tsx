import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

export const inputClass =
  "mt-1 block w-full rounded border-2 border-slate-600 bg-white px-3 py-2 text-base aria-invalid:border-red-700";
export const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded bg-brand-700 px-5 py-2 font-semibold text-white hover:bg-brand-800 disabled:opacity-60";
export const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded border-2 border-slate-700 bg-white px-5 py-2 font-semibold text-slate-900 hover:bg-slate-100";
export const linkClass = "font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800";

type Described = { name: string; label: ReactNode; hint?: ReactNode; error?: string };

function describedBy(name: string, hint: ReactNode, error: string | undefined): string | undefined {
  const ids = [hint ? `${name}-hint` : null, error ? `${name}-error` : null].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

function HintAndError({ name, hint, error }: Omit<Described, "label">) {
  return (
    <>
      {hint && (
        <p id={`${name}-hint`} className="mt-1 text-sm text-slate-700">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${name}-error`} className="mt-1 font-semibold text-red-800">
          <span className="sr-only">Error: </span>
          {error}
        </p>
      )}
    </>
  );
}

export function TextField({
  name,
  label,
  hint,
  error,
  className,
  ...input
}: Described & Omit<InputHTMLAttributes<HTMLInputElement>, "name">) {
  return (
    <div className={className ?? "mt-5"}>
      <label htmlFor={name} className="block font-semibold">
        {label}
      </label>
      <HintAndError name={name} hint={hint} error={error} />
      <input
        id={name}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(name, hint, error)}
        className={inputClass}
        {...input}
      />
    </div>
  );
}

export function TextAreaField({
  name,
  label,
  hint,
  error,
  ...textarea
}: Described & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "name">) {
  return (
    <div className="mt-5">
      <label htmlFor={name} className="block font-semibold">
        {label}
      </label>
      <HintAndError name={name} hint={hint} error={error} />
      <textarea
        id={name}
        name={name}
        rows={4}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(name, hint, error)}
        className={inputClass}
        {...textarea}
      />
    </div>
  );
}

export type Option = { value: string; label: string; group?: string };

export function SelectField({
  name,
  label,
  hint,
  error,
  options,
  placeholder,
  ...select
}: Described & { options: Option[]; placeholder?: string } & Omit<SelectHTMLAttributes<HTMLSelectElement>, "name">) {
  const groups = [...new Set(options.map((option) => option.group ?? ""))];
  const renderOptions = (group: string) =>
    options
      .filter((option) => (option.group ?? "") === group)
      .map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ));
  return (
    <div className="mt-5">
      <label htmlFor={name} className="block font-semibold">
        {label}
      </label>
      <HintAndError name={name} hint={hint} error={error} />
      <select
        id={name}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(name, hint, error)}
        className={inputClass}
        {...select}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {groups.map((group) =>
          group ? (
            <optgroup key={group} label={group}>
              {renderOptions(group)}
            </optgroup>
          ) : (
            renderOptions(group)
          ),
        )}
      </select>
    </div>
  );
}

/** Radio buttons grouped in a fieldset; the first button carries the group's id for error links. */
export function RadioGroup({
  name,
  legend,
  hint,
  error,
  options,
  defaultValue,
}: Omit<Described, "label"> & { legend: ReactNode; options: Option[]; defaultValue: string }) {
  return (
    <fieldset className="mt-3" aria-describedby={describedBy(name, hint, error)}>
      <legend className="font-semibold">{legend}</legend>
      <HintAndError name={name} hint={hint} error={error} />
      <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
        {options.map((option, index) => {
          const id = index === 0 ? name : `${name}-${option.value}`;
          return (
            <div key={option.value} className="flex items-center gap-3">
              <input
                id={id}
                type="radio"
                name={name}
                value={option.value}
                defaultChecked={defaultValue === option.value}
                className="size-6 accent-brand-700"
              />
              <label htmlFor={id} className="py-1">
                {option.label}
              </label>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
