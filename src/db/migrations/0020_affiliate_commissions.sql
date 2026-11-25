CREATE TYPE "public"."commission_status" AS ENUM('pending', 'approved', 'reversed');--> statement-breakpoint
CREATE TABLE "affiliate_commissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feed_source_key" text NOT NULL,
	"network_transaction_id" text NOT NULL,
	"retailer_id" uuid NOT NULL,
	"offer_id" uuid,
	"click_reference" text,
	"status" "commission_status" NOT NULL,
	"commission_minor" integer NOT NULL,
	"approved_minor" integer DEFAULT 0 NOT NULL,
	"reversed_minor" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'GBP' NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"status_updated_at" timestamp with time zone NOT NULL,
	"last_import_run_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "affiliate_commissions_currency_gbp" CHECK ("affiliate_commissions"."currency" = 'GBP'),
	CONSTRAINT "affiliate_commissions_non_negative" CHECK ("affiliate_commissions"."commission_minor" >= 0 and "affiliate_commissions"."approved_minor" >= 0 and "affiliate_commissions"."reversed_minor" >= 0 and "affiliate_commissions"."reversed_minor" <= "affiliate_commissions"."approved_minor"),
	CONSTRAINT "affiliate_commissions_period_order" CHECK ("affiliate_commissions"."period_end" >= "affiliate_commissions"."period_start")
);
--> statement-breakpoint
CREATE TABLE "commission_import_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feed_source_key" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"report_hash" text NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"imported_by_id" text NOT NULL,
	"imported_by_name" text NOT NULL,
	"record_count" integer DEFAULT 0 NOT NULL,
	"created_count" integer DEFAULT 0 NOT NULL,
	"updated_count" integer DEFAULT 0 NOT NULL,
	"unchanged_count" integer DEFAULT 0 NOT NULL,
	"rejected_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "commission_import_runs_period_order" CHECK ("commission_import_runs"."period_end" >= "commission_import_runs"."period_start")
);
--> statement-breakpoint
ALTER TABLE "affiliate_commissions" ADD CONSTRAINT "affiliate_commissions_last_import_run_id_commission_import_runs_id_fk" FOREIGN KEY ("last_import_run_id") REFERENCES "public"."commission_import_runs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "affiliate_commissions_source_tx_unique" ON "affiliate_commissions" USING btree ("feed_source_key","network_transaction_id");--> statement-breakpoint
CREATE INDEX "affiliate_commissions_period_idx" ON "affiliate_commissions" USING btree ("occurred_at","status");--> statement-breakpoint
CREATE INDEX "affiliate_commissions_retailer_idx" ON "affiliate_commissions" USING btree ("retailer_id","feed_source_key");--> statement-breakpoint
CREATE INDEX "commission_import_runs_source_idx" ON "commission_import_runs" USING btree ("feed_source_key","imported_at");