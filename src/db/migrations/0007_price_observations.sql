CREATE TYPE "public"."price_observation_source" AS ENUM('feed', 'editor');--> statement-breakpoint
CREATE TABLE "price_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offer_id" uuid NOT NULL,
	"price_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"first_observed_at" timestamp with time zone NOT NULL,
	"last_observed_at" timestamp with time zone NOT NULL,
	"observation_count" integer DEFAULT 1 NOT NULL,
	"source" "price_observation_source" NOT NULL,
	"feed_source_key" text,
	"first_import_run_id" uuid,
	"last_import_run_id" uuid,
	"editor_id" text,
	"editor_name" text,
	"audit_entry_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_observations_price_non_negative" CHECK ("price_observations"."price_minor" >= 0),
	CONSTRAINT "price_observations_currency_gbp" CHECK ("price_observations"."currency" = 'GBP'),
	CONSTRAINT "price_observations_period" CHECK ("price_observations"."last_observed_at" >= "price_observations"."first_observed_at" and "price_observations"."observation_count" >= 1),
	CONSTRAINT "price_observations_provenance" CHECK (("price_observations"."source" = 'feed' and "price_observations"."feed_source_key" is not null and "price_observations"."first_import_run_id" is not null and "price_observations"."last_import_run_id" is not null)
        or ("price_observations"."source" = 'editor' and "price_observations"."editor_id" is not null and "price_observations"."editor_name" is not null and "price_observations"."audit_entry_id" is not null and "price_observations"."observation_count" = 1))
);
--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "comparison_price_origin" "offer_origin";--> statement-breakpoint
ALTER TABLE "price_observations" ADD CONSTRAINT "price_observations_offer_id_retailer_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."retailer_offers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_observations" ADD CONSTRAINT "price_observations_audit_entry_id_audit_entries_id_fk" FOREIGN KEY ("audit_entry_id") REFERENCES "public"."audit_entries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "price_observations_offer_idx" ON "price_observations" USING btree ("offer_id","last_observed_at");