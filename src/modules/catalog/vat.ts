/** Whether an item price is stated including or excluding VAT; shown only when the source states it. */
export const vatBases = ["includes", "excludes", "not_stated"] as const;
export type VatBasis = (typeof vatBases)[number];
