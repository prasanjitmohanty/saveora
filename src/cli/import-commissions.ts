// Imports an affiliate-network commission report JSON file for a registered Feed Source:
//   npm run commissions:import -- --source <key> --file <path>
// Idempotent: re-importing the same report leaves existing transactions unchanged.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { closeDb } from "@/db/client";
import { importCommissionReport } from "@/modules/reporting";

const { values } = parseArgs({
  options: {
    source: { type: "string" },
    file: { type: "string" },
  },
});

if (!values.source || !values.file) {
  console.error("Usage: npm run commissions:import -- --source <key> --file <path>");
  process.exit(1);
}

try {
  const reportJson = await readFile(path.resolve(process.cwd(), values.file), "utf8");
  const result = await importCommissionReport({
    sourceKey: values.source,
    reportJson,
    actor: { id: "cli:commissions-import", name: "Commission import CLI" },
  });
  if (!result.ok) {
    console.error(result.error);
    process.exitCode = 1;
  } else {
    const { counts } = result;
    console.log(
      `${result.feedSourceKey} (${result.periodStart} to ${result.periodEnd}): ` +
        `${counts.records} records (${counts.created} created, ${counts.updated} updated, ` +
        `${counts.unchanged} unchanged, ${counts.rejected} rejected) [run ${result.runId}]`,
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
