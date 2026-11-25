// Discovery page state lives in the URL (GET forms and links), so pages work
// without client JavaScript and every result page can be shared. This parses
// it leniently: unknown values are ignored; mistyped prices are reported.
import { parsePounds } from "@/lib/money";
import {
  availabilityFilters,
  deliveryRegions,
  type AvailabilityFilter,
  type DealSearch,
  type DealSort,
  type DeliveryRegion,
} from "@/modules/catalog";

export type SearchParams = Record<string, string | string[] | undefined>;

/** Minimum verified saving choices, in percent. */
export const minSavingOptions = [10, 20, 30, 50] as const;

export const sortLabels: Record<DealSort, string> = {
  relevance: "Relevance",
  recommended: "Recommended",
  newest: "Newest Deals",
  saving: "Biggest verified saving",
};

/** Sorts offered with and without a search query; the first is the default. */
export function sortOptions(hasQuery: boolean): DealSort[] {
  return hasQuery ? ["relevance", "newest", "saving"] : ["recommended", "newest", "saving"];
}

/** The submitted form values, echoed back into the form and links. */
export type DiscoveryForm = {
  q: string;
  retailer: string;
  minPrice: string;
  maxPrice: string;
  minSaving: string;
  availability: string;
  region: string;
  sort: string;
};

export type DiscoveryParams = {
  form: DiscoveryForm;
  search: Omit<DealSearch, "now" | "categorySlug">;
  errors: Partial<Record<"minPrice" | "maxPrice", string>>;
  page: number;
  /** True for any filtered, sorted, paginated or searched variant of a page (not indexable). */
  isVariant: boolean;
};

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/**
 * The shopper's chosen delivery nation (`region`), or null. It is only ever
 * chosen by the shopper and carried in the URL between discovery and Product
 * pages: never inferred from IP, geolocation or language, never stored in a cookie.
 */
export function parseRegion(params: SearchParams): DeliveryRegion | null {
  const region = first(params.region);
  return (deliveryRegions as readonly string[]).includes(region) ? (region as DeliveryRegion) : null;
}

/** A link to `path` that keeps the chosen delivery nation. */
export function regionHref(path: string, region: DeliveryRegion | null): string {
  return region ? `${path}?${new URLSearchParams({ region })}` : path;
}

/** Reads discovery state from search params. `allowQuery` is false on category and retailer pages. */
export function parseDiscoveryParams(params: SearchParams, options: { allowQuery: boolean }): DiscoveryParams {
  const form: DiscoveryForm = {
    q: options.allowQuery ? first(params.q).slice(0, 200) : "",
    retailer: first(params.retailer),
    minPrice: first(params.minPrice),
    maxPrice: first(params.maxPrice),
    minSaving: first(params.minSaving),
    availability: first(params.availability),
    region: first(params.region),
    sort: first(params.sort),
  };
  const search: DiscoveryParams["search"] = {};
  const errors: DiscoveryParams["errors"] = {};

  if (form.q) search.query = form.q;
  if (/^[a-z0-9-]{1,100}$/.test(form.retailer)) search.retailerSlug = form.retailer;
  else form.retailer = "";

  const minPrice = form.minPrice ? parsePounds(form.minPrice) : null;
  const maxPrice = form.maxPrice ? parsePounds(form.maxPrice) : null;
  if (form.minPrice && minPrice === null) errors.minPrice = "Enter a minimum price in pounds, like 25 or 24.99";
  if (form.maxPrice && maxPrice === null) errors.maxPrice = "Enter a maximum price in pounds, like 25 or 24.99";
  if (minPrice !== null) search.minPricePence = minPrice;
  if (maxPrice !== null) {
    if (minPrice !== null && maxPrice < minPrice) {
      errors.maxPrice = "The maximum price must be at least the minimum price";
    } else {
      search.maxPricePence = maxPrice;
    }
  }

  const minSaving = Number(form.minSaving);
  if ((minSavingOptions as readonly number[]).includes(minSaving)) search.minSavingPercent = minSaving;
  else form.minSaving = "";
  if ((availabilityFilters as readonly string[]).includes(form.availability)) {
    search.availability = form.availability as AvailabilityFilter;
  } else form.availability = "";
  if ((deliveryRegions as readonly string[]).includes(form.region)) search.region = form.region as DeliveryRegion;
  else form.region = "";

  const sorts = sortOptions(Boolean(form.q));
  const sort = (sorts as string[]).includes(form.sort) ? (form.sort as DealSort) : sorts[0]!;
  search.sort = sort;
  form.sort = sort;

  const pageNumber = Number(first(params.page));
  const page = Number.isSafeInteger(pageNumber) && pageNumber >= 1 ? pageNumber : 1;
  search.page = page;

  return {
    form,
    search,
    errors,
    page,
    isVariant: Object.values(params).some((value) => first(value) !== ""),
  };
}

/** A link to `path` with the form's state (omitting empty values and the default sort) and a page number. */
export function discoveryHref(path: string, form: DiscoveryForm, page = 1): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(form)) {
    if (!value) continue;
    if (key === "sort" && value === sortOptions(Boolean(form.q))[0]) continue;
    query.set(key, value);
  }
  if (page > 1) query.set("page", String(page));
  const search = query.toString();
  return search ? `${path}?${search}` : path;
}
