// Editorial management of Products and Retailer Offers through the console.
// Every change is validated here (the server), written in a transaction
// together with its append-only audit entry.
import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, ne, sql } from "drizzle-orm";
import { getDb, type Database, type DbExecutor } from "@/db/client";
import { isCalendarDate, londonDate, londonLocalToInstant } from "@/lib/london-time";
import { parsePounds } from "@/lib/money";
import { vatBases, type VatBasis } from "./delivery";
import { recordPriceObservation } from "./observations";
import { deliveryRegionLabels, penceToPounds, toLondonLocalInput } from "./presentation";
import {
  parsePromotionValue,
  stackabilities,
  type CashbackTerms,
  type CouponEligibility,
  type CouponTerms,
  type PromotionValue,
} from "./promotions";
import { checkRetailerUrl, normaliseGtin } from "./rules";
import {
  auditEntries,
  bundleItems,
  categories,
  deliveryRegions,
  products,
  retailerOffers,
  retailers,
  stockStatuses,
  type AuditEntityType,
  type DeliveryRegion,
  type OfferOrigin,
  type PublicationState,
  type StockStatus,
} from "./schema";

/** The editor responsible for a change, as recorded in the audit trail. */
export type Actor = { id: string; name: string };

/** Validation messages keyed by form field name, in form order. */
export type FieldErrors = Record<string, string>;

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Changes = Record<string, { before: unknown; after: unknown }>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MANUAL_SOURCE = "manual";

/** Treats absent, blank and empty values alike so they don't show up as changes. */
function auditable(value: unknown): unknown {
  if (value === undefined || value === "") return null;
  if (Array.isArray(value) && value.length === 0) return null;
  if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0) return null;
  return value;
}

/** JSON with object keys sorted, so values read back from jsonb (which reorders keys) compare equal. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    entry && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : entry,
  );
}

function diff(before: Record<string, unknown>, after: Record<string, unknown>): Changes {
  const changes: Changes = {};
  for (const [field, value] of Object.entries(after)) {
    const [from, to] = [auditable(before[field]), auditable(value)];
    if (canonical(from) !== canonical(to)) changes[field] = { before: from, after: to };
  }
  return changes;
}

async function recordAudit(
  tx: DbExecutor,
  actor: Actor,
  entityType: AuditEntityType,
  entityId: string,
  action: string,
  changes: Changes,
): Promise<string> {
  const [entry] = await tx
    .insert(auditEntries)
    .values({ actorId: actor.id, actorName: actor.name, entityType, entityId, action, changes })
    .returning({ id: auditEntries.id });
  return entry!.id;
}

/**
 * Appends an audit entry. Pass the transaction that makes the audited change
 * so the change and its entry are written together.
 */
export async function recordAuditEntry(
  tx: DbExecutor,
  entry: { actor: Actor; entityType: AuditEntityType; entityId: string; action: string; changes: Changes },
): Promise<void> {
  await recordAudit(tx, entry.actor, entry.entityType, entry.entityId, entry.action, entry.changes);
}

function ordered(errors: FieldErrors, order: readonly string[]): FieldErrors {
  return Object.fromEntries(order.filter((field) => errors[field]).map((field) => [field, errors[field]!]));
}

// ---------------------------------------------------------------------------
// Reference data

export type CategoryOption = { slug: string; name: string; parentName: string | null };

/** The controlled category taxonomy: each top-level category followed by its subcategories. */
export async function listCategories(): Promise<CategoryOption[]> {
  const rows = await getDb()
    .select({
      id: categories.id,
      slug: categories.slug,
      name: categories.name,
      parentId: categories.parentId,
      position: categories.position,
    })
    .from(categories)
    .orderBy(asc(categories.position), asc(categories.name));
  const options: CategoryOption[] = [];
  for (const parent of rows.filter((row) => row.parentId === null)) {
    options.push({ slug: parent.slug, name: parent.name, parentName: null });
    for (const child of rows.filter((row) => row.parentId === parent.id)) {
      options.push({ slug: child.slug, name: child.name, parentName: parent.name });
    }
  }
  return options;
}

export type RetailerOption = { slug: string; name: string; approvedDomains: string[] };

export async function listRetailers(): Promise<RetailerOption[]> {
  return getDb()
    .select({ slug: retailers.slug, name: retailers.name, approvedDomains: retailers.approvedDomains })
    .from(retailers)
    .orderBy(asc(retailers.name));
}

// ---------------------------------------------------------------------------
// Products

/** Product form input as submitted by an editor. */
export type ProductDraft = {
  brand: string;
  name: string;
  /** One `Attribute: value` pair per line. */
  variantAttributes: string;
  gtin: string;
  mpn: string;
  categorySlug: string;
  /** Only for a Bundle: one included Product per line, as a quantity and its GTIN (or Product slug), like `2 × 5012345678900`. */
  bundleItems: string;
};

export type ProductReference = { id: string; displayName: string };

export type SaveProductResult =
  { ok: true; productId: string } | { ok: false; errors: FieldErrors; existingProduct?: ProductReference };

const productFieldOrder = ["brand", "name", "variantAttributes", "gtin", "mpn", "category", "bundleItems"] as const;

/** One line of a Bundle's contents, resolved to the Product it includes. */
type BundleLine = { itemProductId: string; quantity: number; label: string };

type ProductValues = {
  brand: string;
  name: string;
  variantAttributes: Record<string, string>;
  gtin: string | null;
  mpn: string | null;
  categoryId: string;
  categoryName: string;
  bundleItems: BundleLine[];
};

function parseVariantAttributes(text: string): Record<string, string> | null {
  const attributes: Record<string, string> = {};
  for (const line of text
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .filter(Boolean)) {
    const separator = line.indexOf(":");
    if (separator <= 0) return null;
    const attribute = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (!attribute || !value || attribute in attributes) return null;
    attributes[attribute] = value;
  }
  return attributes;
}

function bundleLineLabel(quantity: number, product: { brand: string; name: string; variantAttributes: Record<string, string> }) {
  const variant = Object.entries(product.variantAttributes)
    .sort(([a], [b]) => a.localeCompare(b, "en-GB"))
    .map(([, value]) => value)
    .join(", ");
  return `${quantity} × ${product.brand} ${product.name}${variant ? ` – ${variant}` : ""}`;
}

/**
 * Resolves a Bundle's contents, one `quantity × GTIN` (or Product slug) per
 * line, to existing Products. A Bundle includes more than one item, never
 * itself or another Bundle, and a Product included in a Bundle can't be one.
 */
async function validateBundleItems(
  text: string,
  productId: string | undefined,
): Promise<{ items: BundleLine[]; error?: undefined } | { error: string }> {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return { items: [] };
  const db = getDb();
  const problems: string[] = [];
  const items: BundleLine[] = [];
  for (const [index, line] of lines.entries()) {
    const label = `Line ${index + 1}`;
    const match = /^(?:(\d{1,3})\s*[×xX*]\s*)?(\S+)$/.exec(line);
    if (!match) {
      problems.push(`${label}: enter a quantity and a GTIN, like 2 × 5012345678900`);
      continue;
    }
    const quantity = match[1] ? Number(match[1]) : 1;
    if (quantity < 1 || quantity > 99) problems.push(`${label}: the quantity must be from 1 to 99`);
    const reference = match[2]!;
    const isGtin = /^\d+$/.test(reference);
    const gtin = isGtin ? normaliseGtin(reference) : null;
    if (isGtin && !gtin) {
      problems.push(`${label}: ${reference} isn’t a valid GTIN`);
      continue;
    }
    const [product] = await db
      .select({
        id: products.id,
        brand: products.brand,
        name: products.name,
        variantAttributes: products.variantAttributes,
      })
      .from(products)
      .where(gtin ? sql`lpad(${products.gtin}, 14, '0') = lpad(${gtin}, 14, '0')` : eq(products.slug, reference));
    if (!product) {
      problems.push(isGtin ? `${label}: no Product has GTIN ${reference}` : `${label}: no Product has the slug ${reference}`);
      continue;
    }
    const name = `${product.brand} ${product.name}`;
    if (product.id === productId) {
      problems.push(`${label}: a Bundle can’t include itself`);
      continue;
    }
    const [nested] = await db
      .select({ id: bundleItems.itemProductId })
      .from(bundleItems)
      .where(eq(bundleItems.bundleProductId, product.id))
      .limit(1);
    if (nested) problems.push(`${label}: ${name} is a Bundle, and Bundles can’t include other Bundles`);
    else if (items.some((item) => item.itemProductId === product.id)) problems.push(`${label}: ${name} is already listed`);
    else items.push({ itemProductId: product.id, quantity, label: bundleLineLabel(quantity, product) });
  }
  if (!problems.length && items.length === 1 && items[0]!.quantity === 1) {
    problems.push("A Bundle must include more than one item, or more than one of an item");
  }
  if (productId) {
    const [includedIn] = await db
      .select({ id: bundleItems.bundleProductId })
      .from(bundleItems)
      .where(eq(bundleItems.itemProductId, productId))
      .limit(1);
    if (includedIn) problems.unshift("This Product is included in a Bundle, so it can’t be one");
  }
  return problems.length ? { error: problems.join(". ") } : { items };
}

async function validateProductDraft(
  draft: ProductDraft,
  productId?: string,
): Promise<{ values: ProductValues; errors?: undefined } | { errors: FieldErrors }> {
  const errors: FieldErrors = {};
  const brand = draft.brand.trim();
  const name = draft.name.trim();
  if (!brand) errors.brand = "Enter the brand";
  else if (brand.length > 100) errors.brand = "Brand must be 100 characters or fewer";
  if (!name) errors.name = "Enter the product name";
  else if (name.length > 200) errors.name = "Product name must be 200 characters or fewer";

  const variantAttributes = parseVariantAttributes(draft.variantAttributes);
  if (!variantAttributes) {
    errors.variantAttributes = "Enter each variant attribute on its own line, like Colour: Slate, without repeats";
  }

  let gtin: string | null = null;
  if (draft.gtin.trim()) {
    gtin = normaliseGtin(draft.gtin);
    if (!gtin) errors.gtin = "Enter a valid 8, 12, 13 or 14-digit GTIN, including its check digit";
  }
  const mpn = draft.mpn.trim() || null;
  if (mpn && mpn.length > 100) errors.mpn = "Manufacturer part number must be 100 characters or fewer";

  const [category] = draft.categorySlug
    ? await getDb()
        .select({ id: categories.id, name: categories.name })
        .from(categories)
        .where(eq(categories.slug, draft.categorySlug))
    : [];
  if (!category) errors.category = "Select a category";

  const bundle = await validateBundleItems(draft.bundleItems, productId);
  if (bundle.error !== undefined) errors.bundleItems = bundle.error;

  if (Object.keys(errors).length || !variantAttributes || !category || bundle.error !== undefined) {
    return { errors: ordered(errors, productFieldOrder) };
  }
  return {
    values: {
      brand,
      name,
      variantAttributes,
      gtin,
      mpn,
      categoryId: category.id,
      categoryName: category.name,
      bundleItems: bundle.items,
    },
  };
}

/**
 * Finds a different Product sharing a stable identifier: the same GTIN
 * (compared as GTIN-14), or the same brand and MPN. Titles are never compared.
 */
async function findIdentifierMatch(
  values: Pick<ProductValues, "brand" | "gtin" | "mpn">,
  excludeProductId?: string,
): Promise<{ field: "gtin" | "mpn"; product: ProductReference } | null> {
  const db = getDb();
  const notSelf = excludeProductId ? ne(products.id, excludeProductId) : undefined;
  const select = { id: products.id, brand: products.brand, name: products.name };
  if (values.gtin) {
    const [match] = await db
      .select(select)
      .from(products)
      .where(and(sql`lpad(${products.gtin}, 14, '0') = lpad(${values.gtin}, 14, '0')`, notSelf));
    if (match) return { field: "gtin", product: { id: match.id, displayName: `${match.brand} ${match.name}` } };
  }
  if (values.mpn) {
    const [match] = await db
      .select(select)
      .from(products)
      .where(
        and(
          sql`lower(${products.brand}) = lower(${values.brand})`,
          sql`upper(${products.mpn}) = upper(${values.mpn})`,
          notSelf,
        ),
      );
    if (match) return { field: "mpn", product: { id: match.id, displayName: `${match.brand} ${match.name}` } };
  }
  return null;
}

function duplicateResult(
  match: { field: "gtin" | "mpn"; product: ProductReference },
  brand: string,
): SaveProductResult {
  const message =
    match.field === "gtin"
      ? "A Product with this GTIN already exists. Add Retailer Offers to that Product instead"
      : `A ${brand} Product with this manufacturer part number already exists. Add Retailer Offers to that Product instead`;
  return { ok: false, errors: { [match.field]: message }, existingProduct: match.product };
}

function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
}

export async function uniqueProductSlug(
  tx: Transaction,
  values: Pick<ProductValues, "brand" | "name" | "variantAttributes">,
): Promise<string> {
  const base = slugify([values.brand, values.name, ...Object.values(values.variantAttributes)].join(" ")) || "product";
  const taken = new Set(
    (
      await tx
        .select({ slug: products.slug })
        .from(products)
        .where(sql`${products.slug} = ${base} or ${products.slug} like ${`${base}-%`}`)
    ).map((row) => row.slug),
  );
  let slug = base;
  for (let suffix = 2; taken.has(slug); suffix++) slug = `${base}-${suffix}`;
  return slug;
}

function productAuditValues(values: ProductValues) {
  return {
    brand: values.brand,
    name: values.name,
    variantAttributes: values.variantAttributes,
    gtin: values.gtin,
    mpn: values.mpn,
    category: values.categoryName,
    bundleItems: values.bundleItems.map((item) => item.label),
  };
}

async function replaceBundleItems(tx: Transaction, productId: string, items: BundleLine[]): Promise<void> {
  await tx.delete(bundleItems).where(eq(bundleItems.bundleProductId, productId));
  if (!items.length) return;
  await tx.insert(bundleItems).values(
    items.map((item, position) => ({
      bundleProductId: productId,
      itemProductId: item.itemProductId,
      quantity: item.quantity,
      position,
    })),
  );
}

/**
 * Creates a Product. A Product sharing a stable identifier with an existing
 * one is refused (and the existing Product returned) rather than duplicated;
 * Products with similar titles are always kept separate.
 */
export async function createProduct(draft: ProductDraft, actor: Actor): Promise<SaveProductResult> {
  const validation = await validateProductDraft(draft);
  if (validation.errors) return { ok: false, errors: validation.errors };
  const { values } = validation;
  const match = await findIdentifierMatch(values);
  if (match) return duplicateResult(match, values.brand);

  const productId = await getDb().transaction(async (tx) => {
    const slug = await uniqueProductSlug(tx, values);
    const [created] = await tx
      .insert(products)
      .values({
        slug,
        brand: values.brand,
        name: values.name,
        gtin: values.gtin,
        mpn: values.mpn,
        variantAttributes: values.variantAttributes,
        categoryId: values.categoryId,
      })
      .returning({ id: products.id });
    await replaceBundleItems(tx, created!.id, values.bundleItems);
    await recordAudit(tx, actor, "product", created!.id, "created", diff({}, productAuditValues(values)));
    return created!.id;
  });
  return { ok: true, productId };
}

export async function updateProduct(productId: string, draft: ProductDraft, actor: Actor): Promise<SaveProductResult> {
  const current = await getProductForEditing(productId);
  if (!current) return { ok: false, errors: { brand: "This Product no longer exists" } };
  const validation = await validateProductDraft(draft, productId);
  if (validation.errors) return { ok: false, errors: validation.errors };
  const { values } = validation;
  const match = await findIdentifierMatch(values, productId);
  if (match) return duplicateResult(match, values.brand);

  await getDb().transaction(async (tx) => {
    await tx
      .update(products)
      .set({
        brand: values.brand,
        name: values.name,
        gtin: values.gtin,
        mpn: values.mpn,
        variantAttributes: values.variantAttributes,
        categoryId: values.categoryId,
        updatedAt: sql`now()`,
      })
      .where(eq(products.id, productId));
    await replaceBundleItems(tx, productId, values.bundleItems);
    const changes = diff(
      {
        brand: current.brand,
        name: current.name,
        variantAttributes: current.variantAttributes,
        gtin: current.gtin,
        mpn: current.mpn,
        category: current.categoryName,
        bundleItems: current.bundleItems.map((item) => item.label),
      },
      productAuditValues(values),
    );
    if (Object.keys(changes).length) await recordAudit(tx, actor, "product", productId, "updated", changes);
  });
  return { ok: true, productId };
}

export type ConsoleOfferSummary = {
  id: string;
  retailerName: string;
  priceMinor: number;
  stockStatus: StockStatus;
  publicationState: PublicationState;
  needsMatchReview: boolean;
};

export type ProductForEditing = {
  id: string;
  slug: string;
  brand: string;
  name: string;
  gtin: string | null;
  mpn: string | null;
  variantAttributes: Record<string, string>;
  categorySlug: string | null;
  categoryName: string | null;
  offers: ConsoleOfferSummary[];
  /** A Bundle's contents: each line's quantity, the GTIN (or slug) it is entered by, and its label. */
  bundleItems: { quantity: number; reference: string; label: string }[];
};

export async function getProductForEditing(productId: string): Promise<ProductForEditing | null> {
  if (!UUID_PATTERN.test(productId)) return null;
  const db = getDb();
  const [product] = await db
    .select({
      id: products.id,
      slug: products.slug,
      brand: products.brand,
      name: products.name,
      gtin: products.gtin,
      mpn: products.mpn,
      variantAttributes: products.variantAttributes,
      categorySlug: categories.slug,
      categoryName: categories.name,
    })
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .where(eq(products.id, productId));
  if (!product) return null;
  const offers = await db
    .select({
      id: retailerOffers.id,
      retailerName: retailers.name,
      priceMinor: retailerOffers.priceMinor,
      stockStatus: retailerOffers.stockStatus,
      publicationState: retailerOffers.publicationState,
      needsMatchReview: retailerOffers.needsMatchReview,
    })
    .from(retailerOffers)
    .innerJoin(retailers, eq(retailers.id, retailerOffers.retailerId))
    .where(eq(retailerOffers.productId, productId))
    .orderBy(asc(retailers.name), asc(retailerOffers.createdAt));
  const contents = await db
    .select({
      quantity: bundleItems.quantity,
      slug: products.slug,
      gtin: products.gtin,
      brand: products.brand,
      name: products.name,
      variantAttributes: products.variantAttributes,
    })
    .from(bundleItems)
    .innerJoin(products, eq(products.id, bundleItems.itemProductId))
    .where(eq(bundleItems.bundleProductId, productId))
    .orderBy(asc(bundleItems.position));
  return {
    ...product,
    offers,
    bundleItems: contents.map((item) => ({
      quantity: item.quantity,
      reference: item.gtin ?? item.slug,
      label: bundleLineLabel(item.quantity, item),
    })),
  };
}

export type ConsoleProductSummary = {
  id: string;
  brand: string;
  name: string;
  variantAttributes: Record<string, string>;
  categoryName: string | null;
  offerCount: number;
  publishedOfferCount: number;
  offersNeedingReview: number;
};

export async function listProductsForConsole(): Promise<ConsoleProductSummary[]> {
  return getDb()
    .select({
      id: products.id,
      brand: products.brand,
      name: products.name,
      variantAttributes: products.variantAttributes,
      categoryName: categories.name,
      offerCount: count(retailerOffers.id),
      publishedOfferCount:
        sql<number>`count(*) filter (where ${retailerOffers.publicationState} = 'published')`.mapWith(Number),
      offersNeedingReview: sql<number>`count(*) filter (where ${retailerOffers.needsMatchReview})`.mapWith(Number),
    })
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(retailerOffers, eq(retailerOffers.productId, products.id))
    .groupBy(products.id, categories.name)
    .orderBy(asc(products.brand), asc(products.name), asc(products.slug));
}

// ---------------------------------------------------------------------------
// Retailer Offers

/** How a nation's delivery is entered: `available`, `unavailable` or `unknown`, and a charge in pounds ("" = not stated). */
export type NationDeliveryDraft = { availability: string; cost: string };

const deliveryAvailabilities = ["available", "unavailable", "unknown"] as const;

const nationFieldKeys: Record<DeliveryRegion, string> = {
  england: "England",
  scotland: "Scotland",
  wales: "Wales",
  northern_ireland: "NorthernIreland",
};

/** Form field names for a nation's delivery, e.g. `deliveryWales` and `deliveryCostWales`. */
export function deliveryFieldNames(region: DeliveryRegion): { availability: string; cost: string } {
  return { availability: `delivery${nationFieldKeys[region]}`, cost: `deliveryCost${nationFieldKeys[region]}` };
}

/** Retailer Offer form input as submitted by an editor. */
export type OfferDraft = {
  retailerSlug: string;
  /** Pounds, e.g. "129.99". */
  price: string;
  /** `includes`, `excludes` or `not_stated`. */
  vatBasis: string;
  stockStatus: string;
  retailerUrl: string;
  delivery: Record<DeliveryRegion, NationDeliveryDraft>;
  deliveryRestrictions: string;
  purchaseConditions: string;
  sourceDetails: string;
  /** London calendar dates, `YYYY-MM-DD`. */
  expiresOn: string;
  recheckOn: string;
  comparisonPrice: string;
  comparisonPriceSource: string;
  /** London wall-clock time, `YYYY-MM-DDTHH:mm`. */
  comparisonPriceObservedAt: string;
  couponCode: string;
  /** An amount like "5.00" or a whole percentage like "10%". */
  couponReduction: string;
  couponMinimumSpend: string;
  /** `everyone`, `restricted` or `not_stated`. */
  couponEligibility: string;
  couponRestriction: string;
  /** `yes`, `no` or `not_stated`. */
  couponStackable: string;
  couponTerms: string;
  couponExpiresOn: string;
  couponSource: string;
  cashbackAmount: string;
  cashbackEligibility: string;
  cashbackRedemption: string;
  cashbackExpiresOn: string;
  cashbackSource: string;
};

/** An offer form with nothing entered. */
export function blankOfferDraft(): OfferDraft {
  return {
    retailerSlug: "",
    price: "",
    vatBasis: "not_stated",
    stockStatus: "",
    retailerUrl: "",
    delivery: Object.fromEntries(deliveryRegions.map((region) => [region, { availability: "unknown", cost: "" }])) as Record<
      DeliveryRegion,
      NationDeliveryDraft
    >,
    deliveryRestrictions: "",
    purchaseConditions: "",
    sourceDetails: "",
    expiresOn: "",
    recheckOn: "",
    comparisonPrice: "",
    comparisonPriceSource: "",
    comparisonPriceObservedAt: "",
    couponCode: "",
    couponReduction: "",
    couponMinimumSpend: "",
    couponEligibility: "not_stated",
    couponRestriction: "",
    couponStackable: "not_stated",
    couponTerms: "",
    couponExpiresOn: "",
    couponSource: "",
    cashbackAmount: "",
    cashbackEligibility: "",
    cashbackRedemption: "",
    cashbackExpiresOn: "",
    cashbackSource: "",
  };
}

export const offerFieldOrder = [
  "retailer",
  "price",
  "vatBasis",
  "stockStatus",
  "retailerUrl",
  "delivery",
  ...deliveryRegions.flatMap((region) => {
    const names = deliveryFieldNames(region);
    return [names.availability, names.cost];
  }),
  "deliveryRestrictions",
  "purchaseConditions",
  "sourceDetails",
  "expiresOn",
  "recheckOn",
  "comparisonPrice",
  "comparisonPriceSource",
  "comparisonPriceObservedAt",
  "couponCode",
  "couponReduction",
  "couponMinimumSpend",
  "couponEligibility",
  "couponRestriction",
  "couponStackable",
  "couponTerms",
  "couponExpiresOn",
  "couponSource",
  "cashbackAmount",
  "cashbackEligibility",
  "cashbackRedemption",
  "cashbackExpiresOn",
  "cashbackSource",
];

type OfferValues = {
  retailerId: string;
  retailerName: string;
  priceMinor: number;
  vatBasis: VatBasis;
  stockStatus: StockStatus;
  retailerUrl: string;
  deliveryRegions: DeliveryRegion[];
  nonDeliveryRegions: DeliveryRegion[];
  deliveryCosts: Partial<Record<DeliveryRegion, number>>;
  deliveryRestrictions: string | null;
  purchaseConditions: string | null;
  sourceDetails: string;
  expiresOn: string | null;
  recheckOn: string | null;
  comparisonPriceMinor: number | null;
  comparisonPriceSource: string | null;
  comparisonPriceObservedAt: Date | null;
  coupon: CouponTerms | null;
  cashback: CashbackTerms | null;
};

function tooLong(value: string, max: number, label: string): string | undefined {
  return value.length > max ? `${label} must be ${max} characters or fewer` : undefined;
}

/**
 * The manual offer publication rules: a known retailer and an https URL on
 * its approved domain, a price, stock status, at least one nation it is
 * delivered to (others are stated as not delivered to, or unknown; a charge
 * only where it delivers), a source,
 * an expiry or recheck date that hasn't passed, and — for any comparison
 * ("was") price — its source, observation time and the promotion terms.
 */
export async function validateOfferDraft(
  draft: OfferDraft,
  now: Date = new Date(),
): Promise<{ values: OfferValues; errors?: undefined } | { errors: FieldErrors }> {
  const errors: FieldErrors = {};
  const today = londonDate(now);

  const [retailer] = draft.retailerSlug
    ? await getDb()
        .select({ id: retailers.id, name: retailers.name, approvedDomains: retailers.approvedDomains })
        .from(retailers)
        .where(eq(retailers.slug, draft.retailerSlug))
    : [];
  if (!retailer) errors.retailer = "Select the retailer";

  const priceMinor = parsePounds(draft.price);
  if (priceMinor === null) errors.price = "Enter the price in pounds and pence, like 129.99";

  const stockStatus = stockStatuses.find((status) => status === draft.stockStatus);
  if (!stockStatus) errors.stockStatus = "Select the stock status";

  const retailerUrl = draft.retailerUrl.trim();
  if (!retailerUrl) errors.retailerUrl = "Enter the retailer product URL";
  else if (retailerUrl.length > 2048) errors.retailerUrl = "The retailer product URL is too long";
  else {
    const check = checkRetailerUrl(retailerUrl, retailer?.approvedDomains ?? []);
    if (check === "invalid") errors.retailerUrl = "Enter a full web address starting with https://";
    else if (check === "not_https") errors.retailerUrl = "The retailer product URL must start with https://";
    else if (check === "off_domain" && retailer) {
      errors.retailerUrl = retailer.approvedDomains.length
        ? `The retailer product URL must be on an approved ${retailer.name} domain (${retailer.approvedDomains.join(", ")})`
        : `${retailer.name} has no approved domains yet, so its product URLs can’t be accepted`;
    }
  }

  const vatBasis = vatBases.find((basis) => basis === (draft.vatBasis || "not_stated"));
  if (!vatBasis) errors.vatBasis = "Select whether the price includes VAT, or Not stated";

  const delivery = validateDelivery(draft, errors);

  const purchaseConditions = draft.purchaseConditions.trim() || null;
  const conditionsTooLong = tooLong(purchaseConditions ?? "", 2000, "Purchase conditions and promotion terms");
  if (conditionsTooLong) errors.purchaseConditions = conditionsTooLong;

  const sourceDetails = draft.sourceDetails.trim();
  const sourceTooLong = tooLong(sourceDetails, 500, "Offer source");
  if (!sourceDetails) errors.sourceDetails = "Enter who or where this offer came from";
  else if (sourceTooLong) errors.sourceDetails = sourceTooLong;

  const dates = { expiresOn: draft.expiresOn.trim(), recheckOn: draft.recheckOn.trim() };
  const dateLabels = { expiresOn: "expiry date", recheckOn: "recheck date" };
  for (const field of ["expiresOn", "recheckOn"] as const) {
    const value = dates[field];
    if (!value) continue;
    if (!isCalendarDate(value)) errors[field] = `Enter the ${dateLabels[field]} as a real date`;
    else if (value < today) errors[field] = `The ${dateLabels[field]} must be today or in the future`;
  }
  if (!dates.expiresOn && !dates.recheckOn) errors.expiresOn = "Enter an expiry date or a recheck date";

  let comparisonPriceMinor: number | null = null;
  let comparisonPriceObservedAt: Date | null = null;
  const comparisonPrice = draft.comparisonPrice.trim();
  const comparisonPriceSource = draft.comparisonPriceSource.trim() || null;
  const observedAt = draft.comparisonPriceObservedAt.trim();
  if (comparisonPrice) {
    comparisonPriceMinor = parsePounds(comparisonPrice);
    if (comparisonPriceMinor === null) {
      errors.comparisonPrice = "Enter the comparison price in pounds and pence, like 149.99";
    } else if (priceMinor !== null && comparisonPriceMinor <= priceMinor) {
      errors.comparisonPrice = "The comparison price must be higher than the current price";
    }
    if (!comparisonPriceSource) errors.comparisonPriceSource = "Enter the source of the comparison price";
    else if (comparisonPriceSource.length > 500) {
      errors.comparisonPriceSource = "Comparison price source must be 500 characters or fewer";
    }
    if (!observedAt) errors.comparisonPriceObservedAt = "Enter when the comparison price was observed";
    else {
      comparisonPriceObservedAt = londonLocalToInstant(observedAt);
      if (!comparisonPriceObservedAt) errors.comparisonPriceObservedAt = "Enter a real date and time";
      else if (comparisonPriceObservedAt > now) {
        errors.comparisonPriceObservedAt = "The comparison price observation can’t be in the future";
      }
    }
    if (!purchaseConditions) errors.purchaseConditions = "Enter the promotion terms for this saving";
  } else if (comparisonPriceSource || observedAt) {
    errors.comparisonPrice = "Enter the comparison price, or clear its source and observation time";
  }

  const coupon = validateCoupon(draft, errors);
  const cashback = validateCashback(draft, errors);

  if (Object.keys(errors).length) return { errors: ordered(errors, offerFieldOrder) };
  return {
    values: {
      coupon,
      cashback,
      retailerId: retailer!.id,
      retailerName: retailer!.name,
      priceMinor: priceMinor!,
      vatBasis: vatBasis!,
      stockStatus: stockStatus!,
      retailerUrl,
      ...delivery,
      purchaseConditions,
      sourceDetails,
      expiresOn: dates.expiresOn || null,
      recheckOn: dates.recheckOn || null,
      comparisonPriceMinor,
      comparisonPriceSource: comparisonPriceMinor === null ? null : comparisonPriceSource,
      comparisonPriceObservedAt,
    },
  };
}

/**
 * Delivery as the Editor recorded it for each nation: delivered to, not
 * delivered to, or not known; a charge (0 = free) only where it is delivered,
 * left empty when not stated. At least one nation must be delivered to.
 */
function validateDelivery(
  draft: OfferDraft,
  errors: FieldErrors,
): Pick<OfferValues, "deliveryRegions" | "nonDeliveryRegions" | "deliveryCosts" | "deliveryRestrictions"> {
  const deliveryRegionsStated: DeliveryRegion[] = [];
  const nonDeliveryRegions: DeliveryRegion[] = [];
  const deliveryCosts: Partial<Record<DeliveryRegion, number>> = {};
  for (const region of deliveryRegions) {
    const names = deliveryFieldNames(region);
    const nation = deliveryRegionLabels[region];
    const entry = draft.delivery[region] ?? { availability: "", cost: "" };
    const availability = deliveryAvailabilities.find((value) => value === entry.availability);
    if (!availability) errors[names.availability] = `Choose whether the offer is delivered to ${nation}`;
    if (availability === "available") deliveryRegionsStated.push(region);
    if (availability === "unavailable") nonDeliveryRegions.push(region);
    const cost = entry.cost.trim();
    if (!cost) continue;
    const costMinor = parsePounds(cost);
    if (costMinor === null) {
      errors[names.cost] = `Enter the delivery charge to ${nation} in pounds and pence, like 3.99, or leave it empty`;
    } else if (availability !== "available") {
      errors[names.cost] = `Remove the delivery charge to ${nation}, or choose Delivers here`;
    } else deliveryCosts[region] = costMinor;
  }
  if (!deliveryRegionsStated.length) {
    errors.delivery = "Choose Delivers here for at least one nation the offer is delivered to";
  }
  const deliveryRestrictions = draft.deliveryRestrictions.trim() || null;
  const restrictionsTooLong = tooLong(deliveryRestrictions ?? "", 2000, "Delivery restrictions");
  if (restrictionsTooLong) errors.deliveryRestrictions = restrictionsTooLong;
  return { deliveryRegions: deliveryRegionsStated, nonDeliveryRegions, deliveryCosts, deliveryRestrictions };
}

const AMOUNT_OR_PERCENT = "an amount like 5.00 or a whole percentage like 10%";

/**
 * A Coupon Code's terms as the Editor stated them: the code and where it was
 * stated are required; anything else not stated stays unknown, so its saving
 * won't count (see ./promotions.ts). An ended code is kept but not shown.
 */
function validateCoupon(draft: OfferDraft, errors: FieldErrors): CouponTerms | null {
  const code = draft.couponCode.trim();
  const reductionText = draft.couponReduction.trim();
  const minimumSpendText = draft.couponMinimumSpend.trim();
  const restriction = draft.couponRestriction.trim();
  const terms = draft.couponTerms.trim();
  const expiresOn = draft.couponExpiresOn.trim();
  const source = draft.couponSource.trim();
  const audience = draft.couponEligibility || "not_stated";
  const stackable = stackabilities.find((value) => value === (draft.couponStackable || "not_stated"));
  const entered =
    [code, reductionText, minimumSpendText, restriction, terms, expiresOn, source].some(Boolean) ||
    audience !== "not_stated" ||
    stackable !== "not_stated";
  if (!entered) return null;

  if (!code) errors.couponCode = "Enter the coupon code, or clear the coupon details";
  else if (!/^\S{1,50}$/.test(code)) errors.couponCode = "The coupon code must be 1 to 50 characters without spaces";
  const reduction = reductionText ? parsePromotionValue(reductionText) : null;
  if (reductionText && !reduction) errors.couponReduction = `Enter the reduction as ${AMOUNT_OR_PERCENT}`;
  const minimumSpendMinor = minimumSpendText ? parsePounds(minimumSpendText) : null;
  if (minimumSpendText && minimumSpendMinor === null) {
    errors.couponMinimumSpend = "Enter the minimum spend in pounds and pence, like 50.00";
  }
  let eligibility: CouponEligibility | null = null;
  if (audience === "everyone" || audience === "not_stated") {
    eligibility = { audience };
    if (restriction) errors.couponRestriction = "Choose “Only some shoppers”, or clear the restriction";
  } else if (audience === "restricted") {
    if (!restriction) errors.couponRestriction = "Describe which shoppers can use the code, like New customers only";
    else if (restriction.length > 200) errors.couponRestriction = "Restriction must be 200 characters or fewer";
    else eligibility = { audience, restriction };
  } else errors.couponEligibility = "Select who can use the code";
  if (!stackable) errors.couponStackable = "Select whether the code can be combined";
  const termsTooLong = tooLong(terms, 2000, "Coupon terms");
  if (termsTooLong) errors.couponTerms = termsTooLong;
  if (expiresOn && !isCalendarDate(expiresOn)) errors.couponExpiresOn = "Enter the date the code ends as a real date";
  if (!source) errors.couponSource = "Enter where the coupon code was stated, like the retailer’s offers page";
  else if (source.length > 500) errors.couponSource = "Coupon source must be 500 characters or fewer";

  if (!code || !eligibility || !stackable) return null;
  return {
    code,
    reduction,
    minimumSpendMinor,
    eligibility,
    stackable,
    terms: terms || null,
    expiresOn: expiresOn || null,
    source,
  };
}

/** Retailer Cashback as the Editor stated it: the amount and where it was stated are required. */
function validateCashback(draft: OfferDraft, errors: FieldErrors): CashbackTerms | null {
  const amountText = draft.cashbackAmount.trim();
  const eligibility = draft.cashbackEligibility.trim();
  const redemption = draft.cashbackRedemption.trim();
  const expiresOn = draft.cashbackExpiresOn.trim();
  const source = draft.cashbackSource.trim();
  if (![amountText, eligibility, redemption, expiresOn, source].some(Boolean)) return null;

  const amount: PromotionValue | null = amountText ? parsePromotionValue(amountText) : null;
  if (!amountText) errors.cashbackAmount = "Enter the cashback amount, or clear the cashback details";
  else if (!amount) errors.cashbackAmount = `Enter the cashback as ${AMOUNT_OR_PERCENT}`;
  const eligibilityTooLong = tooLong(eligibility, 1000, "Who can claim");
  if (eligibilityTooLong) errors.cashbackEligibility = eligibilityTooLong;
  const redemptionTooLong = tooLong(redemption, 1000, "How to claim");
  if (redemptionTooLong) errors.cashbackRedemption = redemptionTooLong;
  if (expiresOn && !isCalendarDate(expiresOn)) errors.cashbackExpiresOn = "Enter the date the cashback ends as a real date";
  if (!source) errors.cashbackSource = "Enter where the cashback was stated, like the retailer’s cashback page";
  else if (source.length > 500) errors.cashbackSource = "Cashback source must be 500 characters or fewer";

  if (!amount) return null;
  return {
    amount,
    eligibility: eligibility || null,
    redemption: redemption || null,
    expiresOn: expiresOn || null,
    source,
  };
}

function offerColumns(values: OfferValues) {
  const columns: Partial<OfferValues> = { ...values };
  delete columns.retailerName;
  return columns as Omit<OfferValues, "retailerName">;
}

type AuditedOfferFields = Pick<
  typeof retailerOffers.$inferSelect,
  | "priceMinor"
  | "vatBasis"
  | "stockStatus"
  | "retailerUrl"
  | "deliveryRegions"
  | "nonDeliveryRegions"
  | "deliveryCosts"
  | "deliveryRestrictions"
  | "purchaseConditions"
  | "sourceDetails"
  | "expiresOn"
  | "recheckOn"
  | "comparisonPriceMinor"
  | "comparisonPriceSource"
  | "comparisonPriceObservedAt"
  | "coupon"
  | "cashback"
> & { retailerName: string };

/** The offer fields recorded in the audit trail, as JSON-friendly values. */
function offerAuditValues(values: AuditedOfferFields) {
  return {
    retailer: values.retailerName,
    priceMinor: values.priceMinor,
    vatBasis: values.vatBasis,
    stockStatus: values.stockStatus,
    retailerUrl: values.retailerUrl,
    deliveryRegions: values.deliveryRegions,
    nonDeliveryRegions: values.nonDeliveryRegions,
    deliveryCosts: values.deliveryCosts,
    deliveryRestrictions: values.deliveryRestrictions,
    purchaseConditions: values.purchaseConditions,
    sourceDetails: values.sourceDetails,
    expiresOn: values.expiresOn,
    recheckOn: values.recheckOn,
    comparisonPriceMinor: values.comparisonPriceMinor,
    comparisonPriceSource: values.comparisonPriceSource,
    comparisonPriceObservedAt: values.comparisonPriceObservedAt?.toISOString() ?? null,
    coupon: values.coupon,
    cashback: values.cashback,
  };
}

export type SaveOfferResult = { ok: true; offerId: string } | { ok: false; errors: FieldErrors };

/** Creates a draft manual Retailer Offer for a Product. */
export async function createManualOffer(productId: string, draft: OfferDraft, actor: Actor): Promise<SaveOfferResult> {
  if (!(await getProductForEditing(productId)))
    return { ok: false, errors: { retailer: "This Product no longer exists" } };
  const validation = await validateOfferDraft(draft);
  if (validation.errors) return { ok: false, errors: validation.errors };
  const { values } = validation;

  const now = new Date();
  const offerId = await getDb().transaction(async (tx) => {
    const [created] = await tx
      .insert(retailerOffers)
      .values({
        ...offerColumns(values),
        comparisonPriceOrigin: values.comparisonPriceMinor === null ? null : "editor",
        productId,
        origin: "editor",
        source: MANUAL_SOURCE,
        externalId: randomUUID(),
        currency: "GBP",
        lastCheckedAt: now,
        publicationState: "draft",
      })
      .returning({ id: retailerOffers.id });
    const auditEntryId = await recordAudit(
      tx,
      actor,
      "retailer_offer",
      created!.id,
      "created",
      diff({}, { ...offerAuditValues(values), publicationState: "draft" }),
    );
    await recordPriceObservation(tx, {
      offerId: created!.id,
      price: { amountMinor: values.priceMinor, currency: "GBP" },
      observedAt: now,
      provenance: { source: "editor", editor: actor, auditEntryId },
    });
    return created!.id;
  });
  return { ok: true, offerId };
}

export type OfferForEditing = {
  id: string;
  product: { id: string; slug: string; brand: string; name: string };
  retailerName: string;
  origin: OfferOrigin;
  source: string;
  lastCheckedAt: Date;
  publicationState: PublicationState;
  needsMatchReview: boolean;
  matchReviewNote: string | null;
  /** Why the latest import couldn't publish this offer (imported offers only). */
  publicationHoldReasons: string[];
  /** When the Feed Source data that last confirmed an imported offer was fetched. */
  sourceFetchedAt: Date | null;
  /** Current values in form shape. */
  draft: OfferDraft;
};

export type StoredOffer = typeof retailerOffers.$inferSelect & { retailerSlug: string; retailerName: string };

async function loadOffer(offerId: string): Promise<StoredOffer | null> {
  if (!UUID_PATTERN.test(offerId)) return null;
  const [row] = await getDb()
    .select({ offer: retailerOffers, retailerSlug: retailers.slug, retailerName: retailers.name })
    .from(retailerOffers)
    .innerJoin(retailers, eq(retailers.id, retailerOffers.retailerId))
    .where(eq(retailerOffers.id, offerId));
  return row ? { ...row.offer, retailerSlug: row.retailerSlug, retailerName: row.retailerName } : null;
}

export function storedOfferDraft(offer: StoredOffer): OfferDraft {
  return {
    retailerSlug: offer.retailerSlug,
    price: penceToPounds(offer.priceMinor),
    vatBasis: offer.vatBasis,
    stockStatus: offer.stockStatus,
    retailerUrl: offer.retailerUrl ?? "",
    ...deliveryDraft(offer),
    purchaseConditions: offer.purchaseConditions ?? "",
    sourceDetails: offer.sourceDetails ?? "",
    expiresOn: offer.expiresOn ?? "",
    recheckOn: offer.recheckOn ?? "",
    comparisonPrice: offer.comparisonPriceMinor === null ? "" : penceToPounds(offer.comparisonPriceMinor),
    comparisonPriceSource: offer.comparisonPriceSource ?? "",
    comparisonPriceObservedAt: toLondonLocalInput(offer.comparisonPriceObservedAt),
    ...couponDraft(offer.coupon),
    ...cashbackDraft(offer.cashback),
  };
}

/** Stored delivery terms in form shape (shared with imports, which pass the same publication rules). */
export function deliveryDraft(
  offer: Pick<StoredOffer, "deliveryRegions" | "nonDeliveryRegions" | "deliveryCosts" | "deliveryRestrictions">,
): Pick<OfferDraft, "delivery" | "deliveryRestrictions"> {
  const delivery = {} as Record<DeliveryRegion, NationDeliveryDraft>;
  for (const region of deliveryRegions) {
    const cost = offer.deliveryCosts[region];
    delivery[region] = {
      availability: offer.deliveryRegions.includes(region)
        ? "available"
        : offer.nonDeliveryRegions.includes(region)
          ? "unavailable"
          : "unknown",
      cost: typeof cost === "number" ? penceToPounds(cost) : "",
    };
  }
  return { delivery, deliveryRestrictions: offer.deliveryRestrictions ?? "" };
}

function promotionValueInput(value: PromotionValue | null): string {
  if (!value) return "";
  return value.kind === "percent" ? `${value.percent}%` : penceToPounds(value.amountMinor);
}

function couponDraft(coupon: CouponTerms | null): Pick<OfferDraft, `coupon${string}` & keyof OfferDraft> {
  return {
    couponCode: coupon?.code ?? "",
    couponReduction: promotionValueInput(coupon?.reduction ?? null),
    couponMinimumSpend: coupon?.minimumSpendMinor == null ? "" : penceToPounds(coupon.minimumSpendMinor),
    couponEligibility: coupon?.eligibility.audience ?? "not_stated",
    couponRestriction: coupon?.eligibility.audience === "restricted" ? coupon.eligibility.restriction : "",
    couponStackable: coupon?.stackable ?? "not_stated",
    couponTerms: coupon?.terms ?? "",
    couponExpiresOn: coupon?.expiresOn ?? "",
    couponSource: coupon?.source ?? "",
  };
}

function cashbackDraft(cashback: CashbackTerms | null): Pick<OfferDraft, `cashback${string}` & keyof OfferDraft> {
  return {
    cashbackAmount: promotionValueInput(cashback?.amount ?? null),
    cashbackEligibility: cashback?.eligibility ?? "",
    cashbackRedemption: cashback?.redemption ?? "",
    cashbackExpiresOn: cashback?.expiresOn ?? "",
    cashbackSource: cashback?.source ?? "",
  };
}

export async function getOfferForEditing(offerId: string): Promise<OfferForEditing | null> {
  const offer = await loadOffer(offerId);
  if (!offer) return null;
  const [product] = await getDb()
    .select({ id: products.id, slug: products.slug, brand: products.brand, name: products.name })
    .from(products)
    .where(eq(products.id, offer.productId));
  return {
    id: offer.id,
    product: product!,
    retailerName: offer.retailerName,
    origin: offer.origin,
    source: offer.source,
    lastCheckedAt: offer.lastCheckedAt,
    publicationState: offer.publicationState,
    needsMatchReview: offer.needsMatchReview,
    matchReviewNote: offer.matchReviewNote,
    publicationHoldReasons: offer.publicationHoldReasons,
    sourceFetchedAt: offer.sourceFetchedAt,
    draft: storedOfferDraft(offer),
  };
}

/**
 * Updates a Retailer Offer. The publication rules apply to every save, so a
 * published offer can never be edited into a state that couldn't be published.
 * Every save records that the Editor checked the offer: a Price Observation of
 * its price, referencing the save's audit entry ("updated", or "checked" when
 * nothing changed). A comparison price counts as the Editor's evidence only
 * once the Editor enters or changes it; an imported was price left as it is
 * stays the feed's.
 */
export async function updateRetailerOffer(offerId: string, draft: OfferDraft, actor: Actor): Promise<SaveOfferResult> {
  const current = await loadOffer(offerId);
  if (!current) return { ok: false, errors: { retailer: "This Retailer Offer no longer exists" } };
  const validation = await validateOfferDraft(draft);
  if (validation.errors) return { ok: false, errors: validation.errors };
  const { values } = validation;

  const comparisonUnchanged =
    values.comparisonPriceMinor === current.comparisonPriceMinor &&
    values.comparisonPriceSource === current.comparisonPriceSource &&
    values.comparisonPriceObservedAt?.getTime() === current.comparisonPriceObservedAt?.getTime();
  const comparisonPriceOrigin =
    values.comparisonPriceMinor === null ? null : comparisonUnchanged ? current.comparisonPriceOrigin : "editor";

  const now = new Date();
  await getDb().transaction(async (tx) => {
    await tx
      .update(retailerOffers)
      .set({ ...offerColumns(values), comparisonPriceOrigin, lastCheckedAt: now, updatedAt: sql`now()` })
      .where(eq(retailerOffers.id, offerId));
    const changes = diff(offerAuditValues(current), offerAuditValues(values));
    const changed = Object.keys(changes).length > 0;
    const auditEntryId = await recordAudit(
      tx,
      actor,
      "retailer_offer",
      offerId,
      changed ? "updated" : "checked",
      changes,
    );
    await recordPriceObservation(tx, {
      offerId,
      price: { amountMinor: values.priceMinor, currency: "GBP" },
      observedAt: now,
      provenance: { source: "editor", editor: actor, auditEntryId },
    });
  });
  return { ok: true, offerId };
}

export type PublicationResult = { ok: true } | { ok: false; errors: FieldErrors };

/**
 * An editor's publication decision. Unpublishing is remembered so feed
 * imports never republish the offer; publishing again clears it.
 */
async function changePublicationState(offer: StoredOffer, state: PublicationState, actor: Actor): Promise<void> {
  const editorUnpublished = state === "unpublished";
  if (offer.publicationState === state && offer.editorUnpublished === editorUnpublished) return;
  await getDb().transaction(async (tx) => {
    await tx
      .update(retailerOffers)
      .set({ publicationState: state, editorUnpublished, publicationHoldReasons: [], updatedAt: sql`now()` })
      .where(eq(retailerOffers.id, offer.id));
    if (offer.publicationState === state) return;
    await recordAudit(tx, actor, "retailer_offer", offer.id, state, {
      publicationState: { before: offer.publicationState, after: state },
    });
  });
}

/** Publishes an offer if it meets the publication rules and its Product match is confirmed. */
export async function publishOffer(offerId: string, actor: Actor): Promise<PublicationResult> {
  const offer = await loadOffer(offerId);
  if (!offer) return { ok: false, errors: { publication: "This Retailer Offer no longer exists" } };
  const validation = await validateOfferDraft(storedOfferDraft(offer));
  const errors: FieldErrors = { ...validation.errors };
  if (offer.needsMatchReview) errors.publication = "Confirm the Product match before publishing";
  if (Object.keys(errors).length) return { ok: false, errors };
  await changePublicationState(offer, "published", actor);
  return { ok: true };
}

export async function unpublishOffer(offerId: string, actor: Actor): Promise<PublicationResult> {
  const offer = await loadOffer(offerId);
  if (!offer) return { ok: false, errors: { publication: "This Retailer Offer no longer exists" } };
  if (offer.publicationState === "published") await changePublicationState(offer, "unpublished", actor);
  return { ok: true };
}

/**
 * Flags that an offer may not be for exactly this Product. The offer stays a
 * separate record and is unpublished until an editor confirms the match.
 */
export async function flagOfferMatchForReview(offerId: string, note: string, actor: Actor): Promise<PublicationResult> {
  const offer = await loadOffer(offerId);
  if (!offer) return { ok: false, errors: { matchReviewNote: "This Retailer Offer no longer exists" } };
  const reason = note.trim();
  if (!reason) return { ok: false, errors: { matchReviewNote: "Explain why this match needs review" } };
  if (reason.length > 1000)
    return { ok: false, errors: { matchReviewNote: "Keep the explanation to 1000 characters or fewer" } };

  const publicationState: PublicationState =
    offer.publicationState === "published" ? "unpublished" : offer.publicationState;
  await getDb().transaction(async (tx) => {
    await tx
      .update(retailerOffers)
      .set({ needsMatchReview: true, matchReviewNote: reason, publicationState, updatedAt: sql`now()` })
      .where(eq(retailerOffers.id, offerId));
    await recordAudit(
      tx,
      actor,
      "retailer_offer",
      offerId,
      "match_flagged",
      diff(
        {
          needsMatchReview: offer.needsMatchReview,
          matchReviewNote: offer.matchReviewNote,
          publicationState: offer.publicationState,
        },
        { needsMatchReview: true, matchReviewNote: reason, publicationState },
      ),
    );
  });
  return { ok: true };
}

export async function confirmOfferMatch(offerId: string, actor: Actor): Promise<PublicationResult> {
  const offer = await loadOffer(offerId);
  if (!offer) return { ok: false, errors: { matchReviewNote: "This Retailer Offer no longer exists" } };
  if (!offer.needsMatchReview) return { ok: true };
  await getDb().transaction(async (tx) => {
    await tx
      .update(retailerOffers)
      .set({ needsMatchReview: false, matchReviewNote: null, updatedAt: sql`now()` })
      .where(eq(retailerOffers.id, offerId));
    await recordAudit(tx, actor, "retailer_offer", offerId, "match_confirmed", {
      needsMatchReview: { before: true, after: false },
      matchReviewNote: { before: offer.matchReviewNote, after: null },
    });
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Audit trail

export type AuditEntryView = {
  id: string;
  occurredAt: Date;
  actorName: string;
  action: string;
  changes: Changes;
};

/** Audit history for a Product or Retailer Offer, newest first. */
export async function listAuditHistory(entityType: AuditEntityType, entityId: string): Promise<AuditEntryView[]> {
  if (!UUID_PATTERN.test(entityId)) return [];
  return getDb()
    .select({
      id: auditEntries.id,
      occurredAt: auditEntries.occurredAt,
      actorName: auditEntries.actorName,
      action: auditEntries.action,
      changes: auditEntries.changes,
    })
    .from(auditEntries)
    .where(and(eq(auditEntries.entityType, entityType), eq(auditEntries.entityId, entityId)))
    .orderBy(desc(auditEntries.occurredAt), desc(sql`${auditEntries.id}`));
}
