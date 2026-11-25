CREATE TYPE "public"."vat_basis" AS ENUM('includes', 'excludes', 'not_stated');--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "non_delivery_regions" "delivery_region"[] DEFAULT '{}'::delivery_region[] NOT NULL;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "delivery_costs" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "delivery_restrictions" text;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "vat_basis" "vat_basis" DEFAULT 'not_stated' NOT NULL;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD CONSTRAINT "retailer_offers_delivery_regions_disjoint" CHECK (not ("retailer_offers"."delivery_regions" && "retailer_offers"."non_delivery_regions"));--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD CONSTRAINT "retailer_offers_delivery_costs_object" CHECK (jsonb_typeof("retailer_offers"."delivery_costs") = 'object');