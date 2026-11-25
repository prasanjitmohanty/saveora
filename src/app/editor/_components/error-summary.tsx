"use client";

import { useEffect, useId, useRef } from "react";
import type { FieldErrors } from "../_lib/form-state";

/**
 * Lists a form's errors with links to the fields, and takes focus when shown
 * so keyboard and screen reader users learn the submission failed.
 */
export function ErrorSummary({ errors }: { errors: FieldErrors | undefined }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const entries = Object.entries(errors ?? {});

  useEffect(() => {
    if (errors && Object.keys(errors).length > 0) ref.current?.focus();
  }, [errors]);

  if (entries.length === 0) return null;
  return (
    <div ref={ref} tabIndex={-1} aria-labelledby={titleId} className="mb-6 rounded border-4 border-red-700 p-4">
      <h2 id={titleId} className="text-lg font-bold">
        There is a problem
      </h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {entries.map(([field, message]) => (
          <li key={field}>
            <a href={`#${field}`} className="font-medium text-red-800 underline underline-offset-4">
              {message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
