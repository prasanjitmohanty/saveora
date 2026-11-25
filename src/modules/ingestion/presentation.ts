import type { SourceDefinition } from "./config";
import type { FeedSourceOverview } from "./ingestion";
import type { ImportRunStatus } from "./schema";

export const importRunStatusLabels: Record<ImportRunStatus, string> = {
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
};

export const feedModeLabels: Record<SourceDefinition["mode"], string> = {
  full: "Full feed (offers missing from it are marked out of stock)",
  delta: "Changes only",
};

export const adapterTypeLabels: Record<SourceDefinition["adapter"]["type"], string> = {
  "fixture-file": "Fixture feed file",
};

/** Whether Import Runs can start for a Feed Source, for operators. */
export function feedSourceStatus(source: Pick<FeedSourceOverview, "enabled" | "paused">): string {
  if (!source.enabled) return "Disabled in configuration";
  return source.paused ? "Paused" : "Active";
}
