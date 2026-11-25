-- Custom SQL migration file, put your code below! ---- Regional delivery (#9). Existing `delivery_regions` keep their meaning: nations the offer is delivered to.
--
-- Manual Offers: the console asked Editors to "select every UK nation the retailer delivers this offer to",
-- so a nation left unticked on an offer with any nation ticked was stated as not delivered to.
UPDATE "retailer_offers"
SET "non_delivery_regions" = coalesce(
  (SELECT array_agg("nation" ORDER BY "nation") FROM unnest(enum_range(NULL::"delivery_region")) AS "nation"
   WHERE NOT ("nation" = ANY ("retailer_offers"."delivery_regions"))),
  '{}'::"delivery_region"[]
)
WHERE "origin" = 'editor' AND cardinality("delivery_regions") > 0;--> statement-breakpoint
-- Imported offers: a feed's region list says where an offer is delivered, not where it isn't, so unlisted
-- nations stay unknown (the next Import Run re-derives everything with the same rule). A feed's single
-- delivery cost was the charge for the offer wherever it was delivered (no restriction text was kept),
-- so it becomes the known cost for each listed nation. Offers without regions (fixtures) stay unknown.
UPDATE "retailer_offers"
SET "delivery_costs" = (
  SELECT coalesce(jsonb_object_agg("nation", "retailer_offers"."delivery_cost_minor"), '{}'::jsonb)
  FROM unnest("retailer_offers"."delivery_regions") AS "nation"
)
WHERE "delivery_cost_minor" IS NOT NULL;
