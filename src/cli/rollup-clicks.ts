// Rolls up raw Outbound Clicks older than 90 days into daily counts and
// deletes the raw rows. Scheduled daily separately from web requests:
//   npm run clicks:rollup
// Safe to re-run; exits non-zero on error so the scheduler can alert.
import { closeDb } from "@/db/client";
import { rollupExpiredClicks } from "@/modules/clicks";

try {
  const result = await rollupExpiredClicks();
  console.log(
    `Rolled up ${result.rolledUpClicks} raw clicks before ${result.cutoffDay} into ${result.updatedBuckets} daily buckets.`,
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
