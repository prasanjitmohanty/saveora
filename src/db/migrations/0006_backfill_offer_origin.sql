-- Custom SQL migration file, put your code below! ---- Offers entered in the editor console (source "manual") are Manual Offers; everything else was supplied by a feed or fixture.
UPDATE "retailer_offers" SET "origin" = 'editor' WHERE "source" = 'manual';
