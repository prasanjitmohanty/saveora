// Deal Rules: the per-category thresholds that decide which Retailer Offers
// are Deals. They live in a versioned JSON file, read from DEAL_RULES_FILE
// (default config/deal-rules.json), so every threshold change is reviewed and
// recorded in version control like the rest of the deployment configuration:
//   { "format": "saveora-deal-rules/v1", "status": "approved" | "provisional", "note"?,
//     "rules": { "<category slug>": { "minSavingPercent", "minSavingPence", "lookbackDays",
//       "minEstablishedDays", "calibration": { "approvedBy", "approvedOn", "basis" } } } }
// A category without a rule (its own or its parent's) has no Deals: the
// default file has no rules until the platform owner approves calibrated
// thresholds. `provisional` files (config/deal-rules.provisional.json) hold
// uncalibrated values for development and tests only.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isCalendarDate } from "@/lib/london-time";
import type { DealRule } from "./deals";

export const DEFAULT_DEAL_RULES_FILE = "config/deal-rules.json";
const FORMAT = "saveora-deal-rules/v1";

export type DealRules = {
  status: "approved" | "provisional";
  /** Category slug → its Deal Rule. */
  rules: Record<string, DealRule>;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function wholeNumber(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

/** Validates a Deal Rules file. Throws with the first problem found. */
export function parseDealRules(content: string): DealRules {
  let config: unknown;
  try {
    config = JSON.parse(content);
  } catch {
    throw new Error("Deal Rules configuration is not valid JSON");
  }
  if (!isObject(config) || config.format !== FORMAT) throw new Error(`Deal Rules configuration must be ${FORMAT}`);
  const status = config.status;
  if (status !== "approved" && status !== "provisional") {
    throw new Error('Deal Rules status must be "approved" or "provisional"');
  }
  if (!isObject(config.rules)) throw new Error("Deal Rules configuration must map category slugs to rules");

  const rules: Record<string, DealRule> = {};
  for (const [category, rule] of Object.entries(config.rules)) {
    const where = `Deal Rule for "${category}"`;
    if (!isObject(rule)) throw new Error(`${where} must be an object`);
    const lookbackDays = wholeNumber(rule.lookbackDays, 1, 365, `${where} lookbackDays`);
    rules[category] = {
      minSavingPercent: wholeNumber(rule.minSavingPercent, 1, 99, `${where} minSavingPercent`),
      minSavingPence: wholeNumber(rule.minSavingPence, 1, 10_000_000, `${where} minSavingPence`),
      lookbackDays,
      minEstablishedDays: wholeNumber(rule.minEstablishedDays, 1, lookbackDays, `${where} minEstablishedDays`),
    };
    if (status === "approved") {
      const calibration = rule.calibration;
      if (
        !isObject(calibration) ||
        typeof calibration.approvedBy !== "string" ||
        !calibration.approvedBy.trim() ||
        typeof calibration.approvedOn !== "string" ||
        !isCalendarDate(calibration.approvedOn) ||
        typeof calibration.basis !== "string" ||
        !calibration.basis.trim()
      ) {
        throw new Error(`${where} needs its calibration: approvedBy, approvedOn (YYYY-MM-DD) and basis`);
      }
    }
  }
  return { status, rules };
}

/** A Product category's Deal Rule: its own, else its parent's; null when neither is configured. */
export function dealRuleFor(
  config: DealRules,
  category: { slug: string; parentSlug: string | null } | null,
): DealRule | null {
  if (!category) return null;
  return config.rules[category.slug] ?? (category.parentSlug ? config.rules[category.parentSlug] : undefined) ?? null;
}

/** The configured Deal Rules, read afresh so a deployed threshold change applies immediately. */
export async function loadDealRules(): Promise<DealRules> {
  const file = process.env.DEAL_RULES_FILE || DEFAULT_DEAL_RULES_FILE;
  const content = await readFile(path.resolve(/* turbopackIgnore: true */ process.cwd(), file), "utf8");
  return parseDealRules(content);
}
