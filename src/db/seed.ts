import { closeDb } from "@/db/client";
import { seedCatalog } from "@/modules/catalog/fixtures";
import { seedFeedSources } from "@/modules/ingestion/fixtures";

try {
  await seedCatalog();
  console.log("Seeded catalog fixtures.");
  const run = await seedFeedSources();
  console.log(`Imported the pilot fixture feed: ${JSON.stringify(run)}`);
} finally {
  await closeDb();
}
