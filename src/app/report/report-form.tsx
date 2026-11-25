"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { ReportReason } from "@/modules/catalog";
import { linkClass } from "../_components/styles";
import { submitReportAction, type ReportFormState } from "./actions";

export type ReasonOption = { value: ReportReason; label: string };

const initialState: ReportFormState = {};

export function ReportOfferForm({
  offerId,
  productSlug,
  reasons,
}: {
  offerId: string;
  productSlug: string;
  reasons: ReasonOption[];
}) {
  const action = submitReportAction.bind(null, offerId, productSlug);
  const [state, formAction, pending] = useActionState(action, initialState);

  if (state.submitted) {
    return (
      <div role="status" className="mt-6 rounded-lg border border-emerald-800 bg-emerald-50 p-5 text-slate-900">
        <h2 className="text-xl font-semibold text-emerald-950">Report received</h2>
        <p className="mt-2">
          Thank you — your report has been queued for our editors (reference{" "}
          <code className="font-mono text-sm">{state.submitted.reportId.slice(0, 8)}</code>).
        </p>
        <p className="mt-2 text-sm text-slate-800">
          {state.submitted.offerSuppressed
            ? "Multiple shoppers have reported this offer, so it has been hidden while our editors review it."
            : state.submitted.claimsPaused
              ? "Any savings claim on this offer has been paused while our editors check it."
              : "Our editors will review this report."}
        </p>
        <p className="mt-2 text-sm text-slate-800">
          {state.submitted.risk === "high"
            ? "High-risk reports (price, misleading terms, or corroborated issues) are reviewed within one UK business day."
            : "Standard reports are reviewed within three UK business days."}
        </p>
        <p className="mt-4 flex flex-wrap gap-6">
          <Link href={`/products/${productSlug}`} className={linkClass}>
            Back to product offers
          </Link>
          <Link href="/contact" className={linkClass}>
            Contact us about unresolved issues
          </Link>
        </p>
      </div>
    );
  }

  const reasonError = state.errors?.reason;
  const detailsError = state.errors?.details;
  const offerError = state.errors?.offerId;

  return (
    <form action={formAction} noValidate className="mt-6 max-w-xl space-y-6">
      {state.errors && Object.keys(state.errors).length > 0 && (
        <div role="alert" className="rounded border-2 border-red-700 bg-red-50 p-4 text-sm text-red-950">
          <p className="font-semibold">Please fix the following before sending your report:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {Object.entries(state.errors).map(([field, message]) => (
              <li key={field}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      {offerError && <p className="text-sm font-medium text-red-700">{offerError}</p>}

      <fieldset aria-describedby={reasonError ? "reason-error" : undefined} className="space-y-3">
        <legend className="text-base font-semibold">What is wrong with this offer?</legend>
        {reasonError && (
          <p id="reason-error" className="text-sm font-medium text-red-700">
            {reasonError}
          </p>
        )}
        <div className="space-y-2">
          {reasons.map((option) => (
            <label
              key={option.value}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded border border-slate-300 px-3 py-2 hover:bg-slate-50"
            >
              <input
                type="radio"
                name="reason"
                value={option.value}
                defaultChecked={state.values?.reason === option.value}
                required
                className="h-4 w-4 accent-emerald-800"
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="report-details" className="block text-base font-semibold">
          Extra details (optional)
        </label>
        <p id="report-details-hint" className="mt-1 text-sm text-slate-700">
          For example, the price shown on the retailer’s website or which term looks wrong. Please don’t include personal
          details — no account is needed.
        </p>
        {detailsError && (
          <p id="report-details-error" className="mt-1 text-sm font-medium text-red-700">
            {detailsError}
          </p>
        )}
        <textarea
          id="report-details"
          name="details"
          rows={4}
          maxLength={500}
          defaultValue={state.values?.details ?? ""}
          aria-describedby={detailsError ? "report-details-hint report-details-error" : "report-details-hint"}
          className="mt-2 block w-full rounded border border-slate-400 px-3 py-2 text-slate-900"
        />
      </div>

      <div className="flex flex-wrap items-center gap-6">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-11 items-center rounded bg-brand-700 px-5 py-2.5 font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
        >
          {pending ? "Sending report…" : "Send report"}
        </button>
        <Link href={`/products/${productSlug}`} className={linkClass}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
