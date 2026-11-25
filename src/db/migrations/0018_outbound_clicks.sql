CREATE TYPE "public"."link_kind" AS ENUM('affiliate', 'direct');--> statement-breakpoint
CREATE TABLE "outbound_click_daily_counts" (
	"day" date NOT NULL,
	"offer_id" uuid NOT NULL,
	"retailer_id" uuid NOT NULL,
	"feed_source_key" text,
	"link_kind" "link_kind" NOT NULL,
	"clicks" integer NOT NULL,
	CONSTRAINT "outbound_click_daily_counts_key" UNIQUE NULLS NOT DISTINCT("day","offer_id","retailer_id","feed_source_key","link_kind"),
	CONSTRAINT "outbound_click_daily_counts_positive" CHECK ("outbound_click_daily_counts"."clicks" > 0)
);
--> statement-breakpoint
CREATE TABLE "outbound_clicks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offer_id" uuid NOT NULL,
	"retailer_id" uuid NOT NULL,
	"feed_source_key" text,
	"link_kind" "link_kind" NOT NULL,
	"clicked_at" timestamp with time zone NOT NULL,
	"click_reference" text,
	CONSTRAINT "outbound_clicks_affiliate_program" CHECK (("outbound_clicks"."link_kind" = 'affiliate') = ("outbound_clicks"."feed_source_key" is not null)),
	CONSTRAINT "outbound_clicks_reference_only_for_affiliate" CHECK ("outbound_clicks"."click_reference" is null or "outbound_clicks"."link_kind" = 'affiliate')
);
--> statement-breakpoint
CREATE INDEX "outbound_click_daily_counts_offer_idx" ON "outbound_click_daily_counts" USING btree ("offer_id","day");--> statement-breakpoint
CREATE INDEX "outbound_clicks_clicked_at_idx" ON "outbound_clicks" USING btree ("clicked_at");--> statement-breakpoint
CREATE INDEX "outbound_clicks_offer_idx" ON "outbound_clicks" USING btree ("offer_id","clicked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_clicks_click_reference_unique" ON "outbound_clicks" USING btree ("click_reference") WHERE "outbound_clicks"."click_reference" is not null;