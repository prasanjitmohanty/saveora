import { closeDb } from "@/db/client";
import { seedCatalog } from "@/modules/catalog/fixtures";

try {
  await seedCatalog();
  console.log("Seeded catalog fixtures.");
} finally {
  await closeDb();
}
