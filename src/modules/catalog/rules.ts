// Pure rules for editorially managed catalog data.

export type RetailerUrlCheck = "ok" | "invalid" | "not_https" | "off_domain";

function normaliseHost(host: string): string {
  return host.toLowerCase().replace(/\.$/, "");
}

/**
 * Checks that a retailer product URL is an absolute https URL on one of the
 * retailer's approved domains (or a subdomain of one). URLs carrying
 * credentials are rejected because they disguise the real destination.
 */
export function checkRetailerUrl(input: string, approvedDomains: readonly string[]): RetailerUrlCheck {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return "invalid";
  }
  if (url.protocol === "http:") return "not_https";
  if (url.protocol !== "https:") return "invalid";
  if (url.username || url.password) return "off_domain";
  const host = normaliseHost(url.hostname);
  const approved = approvedDomains.some((domain) => {
    const approvedHost = normaliseHost(domain);
    return host === approvedHost || host.endsWith(`.${approvedHost}`);
  });
  return approved ? "ok" : "off_domain";
}

/**
 * Normalises a GTIN (EAN-8, UPC-A, EAN-13 or GTIN-14) by removing spaces and
 * checking its length and check digit. Returns null if it is not a valid GTIN.
 */
export function normaliseGtin(input: string): string | null {
  const gtin = input.replace(/\s/g, "");
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(gtin)) return null;
  const digits = [...gtin].map(Number);
  const checkDigit = digits.pop()!;
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === checkDigit ? gtin : null;
}

/** The stable identifiers and variant attributes that decide whether two records are the same Product. */
export type ProductIdentity = {
  brand: string;
  gtin: string | null;
  mpn: string | null;
  variantAttributes: Record<string, string>;
};

export type MatchCandidate = ProductIdentity & { id: string; displayName: string };

export type MatchAssessment =
  | { kind: "exact"; productId: string }
  | { kind: "new" }
  /** Not merged: held for editorial review, on the candidate Product if there is one. */
  | { kind: "uncertain"; productId: string | null; reason: string };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const attributeKey = (name: string) => name.trim().toLowerCase().replace(/^color$/, "colour");

/**
 * Decides whether a supplied record is exactly an existing Product, given the
 * Products sharing its GTIN and its brand + MPN. Only stable identifiers and
 * compatible variant attributes establish a match; titles are never compared.
 */
export function assessProductMatch(
  identity: ProductIdentity,
  byGtin: MatchCandidate | null,
  byMpn: MatchCandidate | null,
): MatchAssessment {
  if (!identity.gtin && !identity.mpn) {
    return {
      kind: "uncertain",
      productId: null,
      reason: "The source record has no GTIN or MPN, so it can’t be matched to a Product exactly",
    };
  }
  if (byGtin && byMpn && byGtin.id !== byMpn.id) {
    return {
      kind: "uncertain",
      productId: byGtin.id,
      reason: `GTIN matches ${byGtin.displayName} but brand and MPN match ${byMpn.displayName}`,
    };
  }
  const candidate = byGtin ?? byMpn;
  if (!candidate) return { kind: "new" };

  const conflicts: string[] = [];
  if (!same(identity.brand, candidate.brand)) {
    conflicts.push(`brand “${identity.brand}” differs from “${candidate.brand}”`);
  }
  if (identity.gtin && candidate.gtin && identity.gtin.padStart(14, "0") !== candidate.gtin.padStart(14, "0")) {
    conflicts.push(`GTIN ${identity.gtin} differs from ${candidate.gtin}`);
  }
  if (identity.mpn && candidate.mpn && !same(identity.mpn, candidate.mpn)) {
    conflicts.push(`MPN “${identity.mpn}” differs from “${candidate.mpn}”`);
  }
  const candidateAttributes = new Map(
    Object.entries(candidate.variantAttributes).map(([name, value]) => [attributeKey(name), value]),
  );
  for (const [name, value] of Object.entries(identity.variantAttributes)) {
    const existing = candidateAttributes.get(attributeKey(name));
    if (existing !== undefined && !same(existing, value)) {
      conflicts.push(`${name} “${value}” differs from “${existing}”`);
    }
  }
  if (conflicts.length) {
    const via = byGtin ? "GTIN" : "brand and MPN";
    return {
      kind: "uncertain",
      productId: candidate.id,
      reason: `Matched ${candidate.displayName} by ${via}, but ${conflicts.join("; ")}`,
    };
  }
  return { kind: "exact", productId: candidate.id };
}
