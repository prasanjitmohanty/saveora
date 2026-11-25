// Independently pauses or resumes a registered Feed Source from the CLI
// (with an append-only audit entry), complementing `/editor/ingestion`:
//   npm run ingest:pause -- --source <key>
//   npm run ingest:pause -- --source <key> --resume
import { parseArgs } from "node:util";
import { closeDb } from "@/db/client";
import { pauseFeedSource, resumeFeedSource, UnknownFeedSourceError } from "@/modules/ingestion";

const { values } = parseArgs({
  options: {
    source: { type: "string" },
    resume: { type: "boolean", default: false },
    actor: { type: "string", default: "CLI operator" },
  },
});

if (!values.source) {
  console.error("Usage: npm run ingest:pause -- --source <key> [--resume]");
  process.exit(1);
}

const actor = { id: "cli:ingest-pause", name: values.actor ?? "CLI operator" };

try {
  if (values.resume) {
    await resumeFeedSource(values.source, actor);
    console.log(`Resumed Feed Source "${values.source}".`);
  } else {
    await pauseFeedSource(values.source, actor);
    console.log(`Paused Feed Source "${values.source}".`);
  }
} catch (error) {
  console.error(error instanceof UnknownFeedSourceError ? error.message : error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
