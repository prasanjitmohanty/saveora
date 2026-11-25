CREATE TYPE "public"."report_reason" AS ENUM('wrong_price', 'dead_link', 'expired_offer', 'misleading_terms');--> statement-breakpoint
CREATE TYPE "public"."report_resolution" AS ENUM('revalidated', 'offer_unpublished', 'invalid_report');--> statement-breakpoint
CREATE TYPE "public"."report_risk" AS ENUM('high', 'standard');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('open', 'resolved');--> statement-breakpoint
CREATE TABLE "offer_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offer_id" uuid NOT NULL,
	"retailer_id" uuid NOT NULL,
	"reason" "report_reason" NOT NULL,
	"details" text,
	"risk" "report_risk" NOT NULL,
	"status" "report_status" DEFAULT 'open' NOT NULL,
	"resolution" "report_resolution",
	"resolution_note" text,
	"due_by" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by_id" text,
	"resolved_by_name" text,
	CONSTRAINT "offer_reports_resolution_consistency" CHECK (("offer_reports"."status" = 'open' and "offer_reports"."resolution" is null and "offer_reports"."resolved_at" is null)
        or ("offer_reports"."status" = 'resolved' and "offer_reports"."resolution" is not null and "offer_reports"."resolved_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "suppressed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "suppression_reason" text;--> statement-breakpoint
ALTER TABLE "offer_reports" ADD CONSTRAINT "offer_reports_offer_id_retailer_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."retailer_offers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_reports" ADD CONSTRAINT "offer_reports_retailer_id_retailers_id_fk" FOREIGN KEY ("retailer_id") REFERENCES "public"."retailers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "offer_reports_status_risk_idx" ON "offer_reports" USING btree ("status","risk","due_by");--> statement-breakpoint
CREATE INDEX "offer_reports_offer_status_idx" ON "offer_reports" USING btree ("offer_id","status");