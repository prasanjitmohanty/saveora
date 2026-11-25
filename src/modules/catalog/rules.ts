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
