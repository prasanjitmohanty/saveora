CREATE TYPE "public"."offer_origin" AS ENUM('editor', 'feed');--> statement-breakpoint
CREATE TYPE "public"."import_run_status" AS ENUM('running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TABLE "import_rejections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"record_id" text,
	"reasons" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "import_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"status" "import_run_status" DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"fetched_at" timestamp with time zone,
	"feed_location" text,
	"feed_content_hash" text,
	"record_count" integer DEFAULT 0 NOT NULL,
	"created_count" integer DEFAULT 0 NOT NULL,
	"updated_count" integer DEFAULT 0 NOT NULL,
	"unchanged_count" integer DEFAULT 0 NOT NULL,
	"rejected_count" integer DEFAULT 0 NOT NULL,
	"held_count" integer DEFAULT 0 NOT NULL,
	"missing_count" integer DEFAULT 0 NOT NULL,
	"failure_reason" text
);
--> statement-breakpoint
CREATE TABLE "ingestion_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"paused_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ingestion_sources_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "origin" "offer_origin" DEFAULT 'feed' NOT NULL;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "editor_unpublished" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "publication_hold_reasons" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "affiliate_url" text;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "delivery_cost_minor" integer;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "source_record" jsonb;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "source_content_hash" text;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "source_fetched_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD COLUMN "source_missing_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "import_rejections" ADD CONSTRAINT "import_rejections_run_id_import_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."import_runs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_source_id_ingestion_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."ingestion_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_rejections_run_idx" ON "import_rejections" USING btree ("run_id","position");--> statement-breakpoint
CREATE INDEX "import_runs_source_started_idx" ON "import_runs" USING btree ("source_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "import_runs_one_running_per_source" ON "import_runs" USING btree ("source_id") WHERE "import_runs"."status" = 'running';--> statement-breakpoint
ALTER TABLE "retailer_offers" ADD CONSTRAINT "retailer_offers_delivery_cost_non_negative" CHECK ("retailer_offers"."delivery_cost_minor" is null or "retailer_offers"."delivery_cost_minor" >= 0);