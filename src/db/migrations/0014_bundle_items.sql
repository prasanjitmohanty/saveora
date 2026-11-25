CREATE TABLE "bundle_items" (
	"bundle_product_id" uuid NOT NULL,
	"item_product_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "bundle_items_bundle_product_id_item_product_id_pk" PRIMARY KEY("bundle_product_id","item_product_id"),
	CONSTRAINT "bundle_items_quantity" CHECK ("bundle_items"."quantity" between 1 and 99),
	CONSTRAINT "bundle_items_not_itself" CHECK ("bundle_items"."bundle_product_id" <> "bundle_items"."item_product_id")
);
--> statement-breakpoint
ALTER TABLE "bundle_items" ADD CONSTRAINT "bundle_items_bundle_product_id_products_id_fk" FOREIGN KEY ("bundle_product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bundle_items" ADD CONSTRAINT "bundle_items_item_product_id_products_id_fk" FOREIGN KEY ("item_product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bundle_items_item_product_idx" ON "bundle_items" USING btree ("item_product_id");