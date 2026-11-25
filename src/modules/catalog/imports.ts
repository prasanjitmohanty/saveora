// Retailer Offers supplied by Feed Sources. Imports reuse the catalog's own
// rules: exact Product matching on stable identifiers, and the same
// publication rules as Manual Offers. Each record is written atomically.
import { and, asc, count, eq, isNull, ne, notInArray, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { londonDate } from "@/lib/london-time";
import { assertValidMoney, type Money } from "@/lib/money";
import {
  blankOfferDraft,
  canonical,
  deliveryDraft,
  uniqueProductSlug,
  validateOfferDraft,
  type FieldErrors,
  type OfferDraft,
  type Transaction,
} from "./editorial";
import type { DeliveryTerms, VatBasis } from "./delivery";
import { recordPriceObservation } from "./observations";
import type { CashbackTerms, CouponTerms } from "./promotions";
import { penceToPounds, toLondonLocalInput } from "./presentation";
import { assessProductMatch, type MatchAssessment, type MatchCandidate, type ProductIdentity } from "./rules";
import {
  bundleItems,
  categories,
  offerReports,
  products,
  retailerOffers,
  retailers,
  type PublicationState,
  type StockStatus,
} from "./schema";

/** Imported offers without a feed expiry must be rechecked within a day of being fetched. */
const RECHECK_AFTER_MS = 24 * 60 * 60 * 1000;

/** One validated source record, expressed in catalog terms. */
export type ImportedOffer = {
  /** Feed Source key, stored as the offer's `source`. */
  source: string;
  /** The Import Run that observed this record, recorded with its Price Observation. */
  importRunId: string;
  /** Stable source record id, stored as the offer's `externalId`. */
  externalId: string;
  retailerSlug: string;
  /** Taxonomy category mapped from the partner category; null when it isn't mapped. */
  categorySlug: string | null;
  partnerCategory: string | null;
  product: ProductIdentity & { name: string };
  price: Money;
  /**
   * The source's "was" price; stored as the offer's comparison price only with
   * promotion terms, and never evidence for a savings claim on its own.
   */
  wasPrice: Money | null;
  /** Provenance recorded with a comparison price, e.g. "Pilot fixture feed (network fixture, feed pilot)". */
  comparisonPriceSource: string;
  stockStatus: StockStatus;
  /** Availability and known cost per launch nation, and restriction text, as the source stated them. */
  delivery: DeliveryTerms;
  vatBasis: VatBasis;
  retailerUrl: string | null;
  affiliateUrl: string | null;
  /** Free-text promotion terms, shown as the retailer stated them. */
  promotionText: string | null;
  /** A voucher with structured terms; its saving counts only under the coupon rules (./promotions.ts). */
  coupon: CouponTerms | null;
  /** Retailer Cashback, shown apart from the price. */
  cashback: CashbackTerms | null;
  /** What a Bundle includes; null unless the source record is a Bundle. */
  bundleItems: ImportedBundleItem[] | null;
  expiresAt: Date | null;
  /** Who or where the offer came from, shown to editors like a Manual Offer's source. */
  sourceDetails: string;
  fetchedAt: Date;
  /** Hash of the source record, to tell unchanged records apart. */
  contentHash: string;
  /** The normalized source record and its provenance, retained as supplied. */
  sourceRecord: Record<string, unknown>;
};

/** One Product a Bundle includes, identified by GTIN, or by brand and MPN. */
export type ImportedBundleItem = {
  gtin: string | null;
  mpn: string | null;
  brand: string | null;
  title: string | null;
  quantity: number;
};

export type ImportOutcome =
  | {
      status: "created" | "updated" | "unchanged";
      offerId: string;
      productId: string;
      published: boolean;
      /** Why the offer isn't published, if it isn't. */
      holdReasons: string[];
    }
  | { status: "rejected"; reasons: string[] };

/** What the catalog keeps in `retailer_offers.source_record` for an imported offer. */
type SourceRecordEnvelope = {
  productIdentity: ProductIdentity;
  partnerCategory: string | null;
  supplied: Record<string, unknown>;
};

function isUniqueViolation(error: unknown): boolean {
  for (let cause = error; cause && typeof cause === "object"; cause = (cause as { cause?: unknown }).cause) {
    if ((cause as { code?: unknown }).code === "23505") return true;
  }
  return false;
}

async function findCandidates(
  tx: Transaction,
  identity: ProductIdentity,
): Promise<[byGtin: MatchCandidate | null, byMpn: MatchCandidate | null]> {
  const columns = {
    id: products.id,
    brand: products.brand,
    name: products.name,
    gtin: products.gtin,
    mpn: products.mpn,
    variantAttributes: products.variantAttributes,
  };
  const toCandidate = (row: Omit<MatchCandidate, "displayName"> & { name: string } | undefined) =>
    row ? { ...row, displayName: `${row.brand} ${row.name}` } : null;
  const [byGtin] = identity.gtin
    ? await tx
        .select(columns)
        .from(products)
        .where(sql`lpad(${products.gtin}, 14, '0') = lpad(${identity.gtin}, 14, '0')`)
    : [];
  const [byMpn] = identity.mpn
    ? await tx
        .select(columns)
        .from(products)
        .where(
          and(
            sql`lower(${products.brand}) = lower(${identity.brand})`,
            sql`upper(${products.mpn}) = upper(${identity.mpn})`,
          ),
        )
    : [];
  return [toCandidate(byGtin), toCandidate(byMpn)];
}

function changedIdentityNote(assessment: MatchAssessment): string {
  const detail =
    assessment.kind === "uncertain"
      ? assessment.reason
      : assessment.kind === "exact"
        ? "they now match a different Product"
        : "they no longer match this Product";
  return `The source changed this offer’s identifiers: ${detail}`;
}

/** Product name without a leading brand, since feed titles often repeat it. */
function productName(brand: string, title: string): string {
  const prefix = `${brand} `;
  return title.length > prefix.length && title.toLowerCase().startsWith(prefix.toLowerCase())
    ? title.slice(prefix.length).trim()
    : title;
}

/** Publication rule failures, worded for an import rather than an editor's form. */
function holdReasonsFor(errors: FieldErrors, input: ImportedOffer, expiresOn: string | null): string[] {
  return Object.entries(errors).map(([field, message]) => {
    if (field === "retailerUrl" && !input.retailerUrl) return "The source supplied no retailer product URL";
    if (field === "delivery") return "The source supplied no delivery regions";
    if (field === "expiresOn" && expiresOn) return `The source says this offer expired on ${expiresOn}`;
    return message;
  });
}

/**
 * Records a Bundle's contents on its Product the first time they can all be
 * resolved to Products in the catalog (by GTIN, or brand and MPN). Until then
 * the offer is held. Contents the source states differently from the
 * Product's, or for a Product already sold as a single item or included in a
 * Bundle (Bundles don't nest), need review.
 */
async function applyBundleContents(
  tx: Transaction,
  productId: string,
  offerId: string | null,
  items: ImportedBundleItem[] | null,
  matchUncertain: boolean,
): Promise<{ holdReasons: string[]; mismatch: string | null }> {
  if (!items) return { holdReasons: [], mismatch: null };
  const holdReasons: string[] = [];
  const resolved: { itemProductId: string; quantity: number }[] = [];
  for (const item of items) {
    const label = item.title ?? item.gtin ?? `${item.brand} ${item.mpn}`;
    const [byGtin, byMpn] = await findCandidates(tx, {
      brand: item.brand ?? "",
      gtin: item.gtin,
      mpn: item.brand ? item.mpn : null,
      variantAttributes: {},
    });
    const match = byGtin ?? byMpn;
    if (!match) {
      holdReasons.push(`Bundle item “${label}” isn’t a Product in the catalog yet`);
      continue;
    }
    if (match.id === productId) {
      holdReasons.push(`Bundle item “${label}” is the Bundle itself`);
      continue;
    }
    const [nested] = await tx
      .select({ id: bundleItems.itemProductId })
      .from(bundleItems)
      .where(eq(bundleItems.bundleProductId, match.id))
      .limit(1);
    if (nested) {
      holdReasons.push(`Bundle item “${label}” is itself a Bundle`);
      continue;
    }
    const listed = resolved.find((entry) => entry.itemProductId === match.id);
    if (listed) listed.quantity += item.quantity;
    else resolved.push({ itemProductId: match.id, quantity: item.quantity });
  }
  if (resolved.some((entry) => entry.quantity > 99)) holdReasons.push("A Bundle item’s quantity is more than 99");
  if (holdReasons.length) return { holdReasons, mismatch: null };

  const [includedIn] = await tx
    .select({ id: bundleItems.bundleProductId })
    .from(bundleItems)
    .where(eq(bundleItems.itemProductId, productId))
    .limit(1);
  if (includedIn) return { holdReasons: [], mismatch: "This Product is included in a Bundle, so it can’t be one" };

  const current = await tx
    .select({ itemProductId: bundleItems.itemProductId, quantity: bundleItems.quantity })
    .from(bundleItems)
    .where(eq(bundleItems.bundleProductId, productId))
    .orderBy(asc(bundleItems.position));
  if (current.length) {
    const sameContents = canonical(sortedContents(current)) === canonical(sortedContents(resolved));
    return { holdReasons: [], mismatch: sameContents ? null : "The source’s Bundle contents differ from this Product’s" };
  }
  // Other offers imported as this Bundle (held until its items resolved) are consistent with it; any other offer sells a single item.
  const [singleItemOffer] = await tx
    .select({ id: retailerOffers.id })
    .from(retailerOffers)
    .where(
      and(
        eq(retailerOffers.productId, productId),
        offerId ? ne(retailerOffers.id, offerId) : undefined,
        sql`coalesce(jsonb_typeof(${retailerOffers.sourceRecord} #> '{supplied,record,bundleItems}'), '') <> 'array'`,
      ),
    )
    .limit(1);
  if (singleItemOffer) {
    return { holdReasons: [], mismatch: "The source lists this offer as a Bundle, but it matches a Product that isn’t one" };
  }
  // Contents are only recorded on a Product the offer certainly belongs to.
  if (matchUncertain) return { holdReasons: [], mismatch: null };
  await tx
    .insert(bundleItems)
    .values(resolved.map((entry, position) => ({ bundleProductId: productId, ...entry, position })));
  return { holdReasons: [], mismatch: null };
}

function sortedContents(contents: { itemProductId: string; quantity: number }[]) {
  return [...contents].sort((a, b) => (a.itemProductId < b.itemProductId ? -1 : 1));
}

async function applyInTransaction(tx: Transaction, input: ImportedOffer, now: Date): Promise<ImportOutcome> {
  assertValidMoney(input.price);
  const [retailer] = await tx
    .select({ id: retailers.id })
    .from(retailers)
    .where(eq(retailers.slug, input.retailerSlug));
  if (!retailer) {
    return { status: "rejected", reasons: [`Retailer “${input.retailerSlug}” is not set up in the catalog`] };
  }

  const identity: ProductIdentity = {
    brand: input.product.brand,
    gtin: input.product.gtin,
    mpn: input.product.mpn,
    variantAttributes: input.product.variantAttributes,
  };
  const [existing] = await tx
    .select()
    .from(retailerOffers)
    .where(and(eq(retailerOffers.source, input.source), eq(retailerOffers.externalId, input.externalId)))
    .for("update");

  const [category] = input.categorySlug
    ? await tx.select({ id: categories.id }).from(categories).where(eq(categories.slug, input.categorySlug))
    : [];

  let productId: string;
  let needsMatchReview = existing?.needsMatchReview ?? false;
  let matchReviewNote = existing?.matchReviewNote ?? null;
  if (existing) {
    productId = existing.productId;
    const previous = (existing.sourceRecord as SourceRecordEnvelope | null)?.productIdentity;
    if (canonical(previous) !== canonical(identity)) {
      const assessment = assessProductMatch(identity, ...(await findCandidates(tx, identity)));
      if (!(assessment.kind === "exact" && assessment.productId === productId)) {
        needsMatchReview = true;
        matchReviewNote = changedIdentityNote(assessment);
      }
    }
  } else {
    const assessment = assessProductMatch(identity, ...(await findCandidates(tx, identity)));
    if (assessment.kind === "exact" || (assessment.kind === "uncertain" && assessment.productId)) {
      productId = (assessment as { productId: string }).productId;
    } else {
      const name = productName(identity.brand, input.product.name);
      const slug = await uniqueProductSlug(tx, {
        brand: identity.brand,
        name,
        variantAttributes: identity.variantAttributes,
      });
      const [created] = await tx
        .insert(products)
        .values({
          slug,
          brand: identity.brand,
          name,
          gtin: identity.gtin,
          mpn: identity.mpn,
          variantAttributes: identity.variantAttributes,
          categoryId: category?.id ?? null,
        })
        .returning({ id: products.id });
      productId = created!.id;
    }
    if (assessment.kind === "uncertain") {
      needsMatchReview = true;
      matchReviewNote = assessment.reason;
    }
  }

  const bundle = await applyBundleContents(tx, productId, existing?.id ?? null, input.bundleItems, needsMatchReview);
  if (bundle.mismatch && !needsMatchReview) {
    needsMatchReview = true;
    matchReviewNote = bundle.mismatch;
  }

  const fetchedAt = input.fetchedAt;
  const expiresOn = input.expiresAt ? londonDate(input.expiresAt) : null;
  const recheckOn = londonDate(new Date(fetchedAt.getTime() + RECHECK_AFTER_MS));
  const claim =
    input.wasPrice && input.promotionText && input.wasPrice.amountMinor > input.price.amountMinor
      ? input.wasPrice
      : null;
  const values = {
    productId,
    retailerId: retailer.id,
    priceMinor: input.price.amountMinor,
    currency: input.price.currency,
    stockStatus: input.stockStatus,
    retailerUrl: input.retailerUrl,
    affiliateUrl: input.affiliateUrl,
    deliveryRegions: input.delivery.deliversTo,
    nonDeliveryRegions: input.delivery.doesNotDeliverTo,
    deliveryCosts: input.delivery.costs,
    deliveryRestrictions: input.delivery.restrictions,
    vatBasis: input.vatBasis,
    purchaseConditions: input.promotionText,
    coupon: input.coupon,
    cashback: input.cashback,
    sourceDetails: input.sourceDetails,
    expiresOn,
    recheckOn,
    comparisonPriceMinor: claim?.amountMinor ?? null,
    comparisonPriceSource: claim ? input.comparisonPriceSource : null,
    comparisonPriceObservedAt: claim ? fetchedAt : null,
    comparisonPriceOrigin: claim ? ("feed" as const) : null,
    needsMatchReview,
    matchReviewNote,
  };

  // Promotions are validated with the source record (ingestion), so the publication rules check the offer itself.
  const draft: OfferDraft = {
    ...blankOfferDraft(),
    retailerSlug: input.retailerSlug,
    price: penceToPounds(values.priceMinor),
    stockStatus: values.stockStatus,
    retailerUrl: values.retailerUrl ?? "",
    vatBasis: values.vatBasis,
    ...deliveryDraft(values),
    purchaseConditions: values.purchaseConditions ?? "",
    sourceDetails: values.sourceDetails,
    expiresOn: expiresOn ?? "",
    recheckOn,
    comparisonPrice: claim ? penceToPounds(claim.amountMinor) : "",
    comparisonPriceSource: values.comparisonPriceSource ?? "",
    comparisonPriceObservedAt: claim ? toLondonLocalInput(fetchedAt) : "",
  };
  const validation = await validateOfferDraft(draft, now);
  const holdReasons = holdReasonsFor(validation.errors ?? {}, input, expiresOn);
  if (input.expiresAt && input.expiresAt <= fetchedAt && !validation.errors?.expiresOn) {
    holdReasons.push(`The source says this offer expired on ${expiresOn}`);
  }
  if (!category) {
    holdReasons.push(
      input.partnerCategory
        ? `Partner category “${input.partnerCategory}” is not mapped to a catalog category`
        : "The source supplied no category",
    );
  }
  holdReasons.push(...bundle.holdReasons);
  if (needsMatchReview) holdReasons.push("The Product match needs editorial review");

  const currentState: PublicationState = existing?.publicationState ?? "draft";
  let publicationState: PublicationState;
  if (holdReasons.length) publicationState = currentState === "published" ? "unpublished" : currentState;
  else if (existing?.editorUnpublished) publicationState = currentState;
  else publicationState = "published";

  const sourceRecord: SourceRecordEnvelope = {
    productIdentity: identity,
    partnerCategory: input.partnerCategory,
    supplied: input.sourceRecord,
  };
  const hasOpenReports = existing
    ? (
        await tx
          .select({ total: count() })
          .from(offerReports)
          .where(and(eq(offerReports.offerId, existing.id), eq(offerReports.status, "open")))
      )[0]!.total > 0
    : false;
  const clearSuppression = !hasOpenReports && !existing?.editorUnpublished && holdReasons.length === 0;
  const row = {
    ...values,
    publicationState,
    publicationHoldReasons: holdReasons,
    sourceRecord,
    sourceContentHash: input.contentHash,
    sourceFetchedAt: fetchedAt,
    sourceMissingSince: null,
    ...(clearSuppression ? { suppressedAt: null, suppressionReason: null } : {}),
    lastCheckedAt: fetchedAt,
  };
  const outcome = { productId, published: publicationState === "published", holdReasons };
  const observe = (offerId: string) =>
    recordPriceObservation(tx, {
      offerId,
      price: input.price,
      observedAt: fetchedAt,
      provenance: { source: "feed", feedSourceKey: input.source, importRunId: input.importRunId },
    });

  if (!existing) {
    const [created] = await tx
      .insert(retailerOffers)
      .values({ ...row, origin: "feed", source: input.source, externalId: input.externalId })
      .returning({ id: retailerOffers.id });
    await observe(created!.id);
    return { status: "created", offerId: created!.id, ...outcome };
  }

  const compared = [
    "productId",
    "retailerId",
    "priceMinor",
    "stockStatus",
    "retailerUrl",
    "affiliateUrl",
    "deliveryRegions",
    "nonDeliveryRegions",
    "deliveryCosts",
    "deliveryRestrictions",
    "vatBasis",
    "purchaseConditions",
    "coupon",
    "cashback",
    "sourceDetails",
    "expiresOn",
    "comparisonPriceMinor",
    "comparisonPriceSource",
    "comparisonPriceOrigin",
    "needsMatchReview",
    "matchReviewNote",
    "publicationState",
    "publicationHoldReasons",
    "sourceContentHash",
    "sourceMissingSince",
  ] as const;
  const changed = compared.some((field) => canonical(existing[field]) !== canonical(row[field]));
  await tx
    .update(retailerOffers)
    .set({ ...row, ...(changed ? { updatedAt: sql`now()` } : {}) })
    .where(eq(retailerOffers.id, existing.id));
  await observe(existing.id);
  return { status: changed ? "updated" : "unchanged", offerId: existing.id, ...outcome };
}

/**
 * Creates or updates the Retailer Offer for one source record, keyed by its
 * source and source record id, creating its Product when no Product shares
 * its identifiers. Uncertain matches are never merged: the offer is flagged
 * for editorial review and held back. Every applied record also records a
 * Price Observation (fetch time, Feed Source and Import Run), unchanged prices
 * included, so the price's freshness is evidenced. Writes are atomic per record.
 */
export async function applyImportedOffer(input: ImportedOffer, now: Date = new Date()): Promise<ImportOutcome> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await getDb().transaction((tx) => applyInTransaction(tx, input, now));
    } catch (error) {
      // Another source created a Product with the same identifier at the same moment: match it instead.
      if (attempt < 3 && isUniqueViolation(error)) continue;
      throw error;
    }
  }
}

/**
 * Marks a source's imported offers that a full feed no longer lists as out
 * of stock, recording when they went missing. Returns how many were marked.
 */
export async function markMissingImportedOffers(
  source: string,
  presentExternalIds: string[],
  observedAt: Date,
): Promise<number> {
  const marked = await getDb()
    .update(retailerOffers)
    .set({ stockStatus: "out_of_stock", sourceMissingSince: observedAt, updatedAt: sql`now()` })
    .where(
      and(
        eq(retailerOffers.source, source),
        eq(retailerOffers.origin, "feed"),
        isNull(retailerOffers.sourceMissingSince),
        notInArray(retailerOffers.externalId, presentExternalIds),
      ),
    )
    .returning({ id: retailerOffers.id });
  return marked.length;
}

export type ImportedOfferSummary = { total: number; published: number };

export async function summariseImportedOffers(source: string): Promise<ImportedOfferSummary> {
  const [row] = await getDb()
    .select({
      total: count(),
      published: sql<number>`count(*) filter (where ${retailerOffers.publicationState} = 'published')`.mapWith(Number),
    })
    .from(retailerOffers)
    .where(and(eq(retailerOffers.source, source), eq(retailerOffers.origin, "feed")));
  return { total: row?.total ?? 0, published: row?.published ?? 0 };
}

export type HeldImportedOffer = {
  offerId: string;
  product: { brand: string; name: string };
  retailerName: string;
  externalId: string;
  publicationState: PublicationState;
  reasons: string[];
};

/** A source's imported offers that aren't published, with the reasons why. */
export async function listHeldImportedOffers(source: string): Promise<HeldImportedOffer[]> {
  const rows = await getDb()
    .select({
      offerId: retailerOffers.id,
      brand: products.brand,
      name: products.name,
      retailerName: retailers.name,
      externalId: retailerOffers.externalId,
      publicationState: retailerOffers.publicationState,
      holdReasons: retailerOffers.publicationHoldReasons,
      matchReviewNote: retailerOffers.matchReviewNote,
      editorUnpublished: retailerOffers.editorUnpublished,
    })
    .from(retailerOffers)
    .innerJoin(products, eq(products.id, retailerOffers.productId))
    .innerJoin(retailers, eq(retailers.id, retailerOffers.retailerId))
    .where(
      and(
        eq(retailerOffers.source, source),
        eq(retailerOffers.origin, "feed"),
        ne(retailerOffers.publicationState, "published"),
      ),
    )
    .orderBy(asc(products.brand), asc(products.name), asc(retailerOffers.externalId));
  return rows.map((row) => ({
    offerId: row.offerId,
    product: { brand: row.brand, name: row.name },
    retailerName: row.retailerName,
    externalId: row.externalId,
    publicationState: row.publicationState,
    reasons: [
      ...row.holdReasons.map((reason) =>
        reason === "The Product match needs editorial review" && row.matchReviewNote
          ? `${reason}: ${row.matchReviewNote}`
          : reason,
      ),
      ...(row.editorUnpublished ? ["Unpublished by an editor"] : []),
    ],
  }));
}
