-- Custom SQL migration file, put your code below! ---- Existing comparison prices came from whoever supplied the offer: an Editor (Manual Offers) or a feed's was price.
UPDATE "retailer_offers" SET "comparison_price_origin" = "origin" WHERE "comparison_price_minor" IS NOT NULL;
--> statement-breakpoint
-- Price Observations are evidence: a row may only record later observations of the same price
-- (last observation, count and Import Run move forward) and is retained for at least 12 months.
CREATE FUNCTION "guard_price_observation_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'TRUNCATE' THEN
		RAISE EXCEPTION 'price_observations cannot be truncated' USING ERRCODE = 'insufficient_privilege';
	ELSIF TG_OP = 'DELETE' THEN
		IF OLD."last_observed_at" > now() - interval '12 months' THEN
			RAISE EXCEPTION 'Price Observations are retained for at least 12 months' USING ERRCODE = 'insufficient_privilege';
		END IF;
		RETURN OLD;
	END IF;
	IF NEW."id" IS DISTINCT FROM OLD."id"
		OR NEW."offer_id" IS DISTINCT FROM OLD."offer_id"
		OR NEW."price_minor" IS DISTINCT FROM OLD."price_minor"
		OR NEW."currency" IS DISTINCT FROM OLD."currency"
		OR NEW."first_observed_at" IS DISTINCT FROM OLD."first_observed_at"
		OR NEW."source" IS DISTINCT FROM OLD."source"
		OR NEW."feed_source_key" IS DISTINCT FROM OLD."feed_source_key"
		OR NEW."first_import_run_id" IS DISTINCT FROM OLD."first_import_run_id"
		OR NEW."editor_id" IS DISTINCT FROM OLD."editor_id"
		OR NEW."editor_name" IS DISTINCT FROM OLD."editor_name"
		OR NEW."audit_entry_id" IS DISTINCT FROM OLD."audit_entry_id"
		OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
		OR NEW."last_observed_at" < OLD."last_observed_at"
		OR NEW."observation_count" < OLD."observation_count" THEN
		RAISE EXCEPTION 'A Price Observation can only be extended by later observations of the same price'
			USING ERRCODE = 'insufficient_privilege';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "price_observations_guard"
	BEFORE UPDATE OR DELETE ON "price_observations"
	FOR EACH ROW EXECUTE FUNCTION "guard_price_observation_change"();
--> statement-breakpoint
CREATE TRIGGER "price_observations_no_truncate"
	BEFORE TRUNCATE ON "price_observations"
	FOR EACH STATEMENT EXECUTE FUNCTION "guard_price_observation_change"();
