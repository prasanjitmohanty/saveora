// Runs Import Runs for Feed Sources registered in configuration. This is the
// scheduled job; it runs separately from web requests:
//   npm run ingest:run                      # every enabled source
//   npm run ingest:run -- --source <key>    # one source (e.g. to retry after a failure)
// Exits non-zero when a run fails, so the scheduler can alert. Re-running is
// always safe. Paused and disabled sources are skipped.
import { parseArgs } from "node:util";
import { closeDb } from "@/db/client";
import {
  runEnabledFeedSources,
  runFeedSource,
  UnknownFeedSourceError,
  type ImportRunResult,
} from "@/modules/ingestion";

function describe(key: string, result: ImportRunResult): string {
  if (result.status === "skipped") return `${key}: skipped (${result.reason.replace("_", " ")})`;
  const { counts } = result;
  const summary =
    `${counts.records} records: ${counts.created} created, ${counts.updated} updated, ` +
    `${counts.unchanged} unchanged, ${counts.rejected} rejected, ` +
    `${counts.held} not published, ${counts.missing} missing`;
  return result.status === "failed"
    ? `${key}: FAILED (${result.failureReason}); ${summary} [run ${result.runId}]`
    : `${key}: succeeded; ${summary} [run ${result.runId}]`;
}

const { values } = parseArgs({ options: { source: { type: "string" } } });

try {
  const results = values.source
    ? [{ key: values.source, result: await runFeedSource(values.source) }]
    : await runEnabledFeedSources();
  if (!results.length) console.log("No enabled Feed Sources are registered in configuration.");
  for (const { key, result } of results) console.log(describe(key, result));
  if (results.some(({ result }) => result.status === "failed")) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof UnknownFeedSourceError ? error.message : error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
