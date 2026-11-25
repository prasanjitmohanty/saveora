CREATE TYPE "public"."delivery_region" AS ENUM('england', 'scotland', 'wales', 'northern_ireland');--> statement-breakpoint
CREATE TYPE "public"."publication_state" AS ENUM('draft', 'published', 'unpublished');--> statement-breakpoint
CREATE TABLE "audit_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text NOT NULL,
	"actor_name" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"action" text NOT NULL,
	"changes" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"parent_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "publication_state" "publication_state" DEFAULT 'draft' NOT NULL;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "retailer_url" text;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "purchase_conditions" text;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "delivery_regions" "delivery_region"[] DEFAULT '{}'::delivery_region[] NOT NULL;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "source_details" text;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "expires_on" date;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "recheck_on" date;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "comparison_price_minor" integer;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "comparison_price_source" text;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "comparison_price_observed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "needs_match_review" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "match_review_note" text;--> statement-breakpoint
ALTER TABLE "retailers" ADD COLUMN "approved_domains" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_entries_entity_idx" ON "audit_entries" USING btree ("entity_type","entity_id","occurred_at");--> statement-breakpoint
CREATE INDEX "categories_parent_id_idx" ON "categories" USING btree ("parent_id");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "products_category_id_idx" ON "products" USING btree ("category_id");--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD CONSTRAINT "retailer_offers_comparison_price_evidenced" CHECK ("retailer_offers"."comparison_price_minor" is null or ("retailer_offers"."comparison_price_minor" >= 0 and "retailer_offers"."comparison_price_source" is not null and "retailer_offers"."comparison_price_observed_at" is not null));--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD CONSTRAINT "retailer_offers_published_not_under_review" CHECK (not ("retailer_offers"."publication_state" = 'published' and "retailer_offers"."needs_match_review"));