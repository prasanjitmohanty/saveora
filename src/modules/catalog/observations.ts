// Price Observations: the platform's record of the prices it has seen for
// each Retailer Offer, written in the same transaction as the offer change
// that observed them (an Import Run or an Editor's save).
import { desc, eq } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import type { Money } from "@/lib/money";
import { FRESHNESS_WINDOW_MS } from "./deals";
import type { Actor } from "./editorial";
import { priceObservations } from "./schema";

/** Where an observed price came from. */
export type ObservationProvenance =
  | { source: "feed"; feedSourceKey: string; importRunId: string }
  | { source: "editor"; editor: Actor; auditEntryId: string };

/**
 * Records that a Retailer Offer's price was observed. Pass the transaction
 * that writes the offer. A feed observation of an unchanged price by the same
 * Feed Source within 24 hours of the previous one extends that row (keeping
 * the latest Import Run) instead of adding a new one.
 */
export async function recordPriceObservation(
  tx: DbExecutor,
  observation: { offerId: string; price: Money; observedAt: Date; provenance: ObservationProvenance },
): Promise<void> {
  const { offerId, price, observedAt, provenance } = observation;
  if (provenance.source === "feed") {
    const [latest] = await tx
      .select()
      .from(priceObservations)
      .where(eq(priceObservations.offerId, offerId))
      .orderBy(desc(priceObservations.lastObservedAt), desc(priceObservations.createdAt))
      .limit(1);
    const gap = latest ? observedAt.getTime() - latest.lastObservedAt.getTime() : -1;
    if (
      latest &&
      latest.source === "feed" &&
      latest.feedSourceKey === provenance.feedSourceKey &&
      latest.priceMinor === price.amountMinor &&
      latest.currency === price.currency &&
      gap >= 0 &&
      gap <= FRESHNESS_WINDOW_MS
    ) {
      await tx
        .update(priceObservations)
        .set({
          lastObservedAt: observedAt,
          lastImportRunId: provenance.importRunId,
          observationCount: latest.observationCount + 1,
        })
        .where(eq(priceObservations.id, latest.id));
      return;
    }
  }
  await tx.insert(priceObservations).values({
    offerId,
    priceMinor: price.amountMinor,
    currency: price.currency,
    firstObservedAt: observedAt,
    lastObservedAt: observedAt,
    source: provenance.source,
    ...(provenance.source === "feed"
      ? {
          feedSourceKey: provenance.feedSourceKey,
          firstImportRunId: provenance.importRunId,
          lastImportRunId: provenance.importRunId,
        }
      : { editorId: provenance.editor.id, editorName: provenance.editor.name, auditEntryId: provenance.auditEntryId }),
  });
}
