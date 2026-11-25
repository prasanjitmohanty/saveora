ALTER TABLE "products" ADD COLUMN "search_name" text GENERATED ALWAYS AS (lower(brand || ' ' || name)) STORED;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple'::regconfig, coalesce(gtin, '') || ' ' || coalesce(mpn, '')), 'A') || setweight(to_tsvector('english'::regconfig, brand), 'A') || setweight(to_tsvector('english'::regconfig, name), 'B') || setweight(jsonb_to_tsvector('english'::regconfig, variant_attributes, '["string"]'::jsonb), 'C')) STORED;--> statement-breakpoint
CREATE INDEX "products_gtin14_idx" ON "products" USING btree (lpad("gtin", 14, '0'));--> statement-breakpoint
CREATE INDEX "products_mpn_upper_idx" ON "products" USING btree (upper("mpn"));--> statement-breakpoint
CREATE INDEX "products_search_name_idx" ON "products" USING btree ("search_name");--> statement-breakpoint
CREATE INDEX "products_name_lower_idx" ON "products" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "products_search_vector_idx" ON "products" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "products_search_name_trgm_idx" ON "products" USING gin ("search_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "retailer_offers_published_product_idx" ON "retailer_offers" USING btree ("product_id") WHERE "retailer_offers"."publication_state" = 'published';