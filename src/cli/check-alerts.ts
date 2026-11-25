// Evaluates enabled, unpaused Feed Sources for critical failures or 24-hour
// staleness. Scheduled every 5 minutes so critical feed failures alert well
// within 15 minutes; exits non-zero when any alert is active.
import { closeDb } from "@/db/client";
import { checkFeedAlerts } from "@/modules/ops";

try {
  const result = await checkFeedAlerts();
  if (result.alerts.length === 0) {
    console.log(`Feed health OK (${result.enabledCount} enabled, ${result.pausedCount} paused).`);
  } else {
    for (const alert of result.alerts) {
      console.error(`[${alert.severity.toUpperCase()}] ${alert.sourceKey} (${alert.kind}): ${alert.message}`);
    }
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
