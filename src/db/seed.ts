import { closeDb } from "@/db/client";
import { seedCatalog } from "@/modules/catalog/fixtures";
import { seedDemoDeals, seedFeedSources } from "@/modules/ingestion/fixtures";

try {
  await seedCatalog();
  console.log("Seeded catalog fixtures.");
  const run = await seedFeedSources();
  console.log(`Imported the pilot fixture feed: ${JSON.stringify(run)}`);
  const demo = await seedDemoDeals();
  console.log(`Imported the demo fixture feed (with its price history on first seed): ${JSON.stringify(demo)}`);
} finally {
  await closeDb();
}
