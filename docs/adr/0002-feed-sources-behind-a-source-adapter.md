# Feed Sources behind a source adapter, with uncertain matches held on the candidate Product

No affiliate network is approved yet (#3), so ingestion is built network-agnostic: each **Feed Source** is registered in a JSON configuration file (`INGESTION_SOURCES_FILE`) and read through a source adapter that maps its feed onto one normalized source record shape (diligence §6). Only a fixture file adapter exists; a network adapter is added once a network is approved, without changing validation, matching, publication or **Import Runs**. The catalog module owns Product matching and the publication rules, so imported offers obey exactly the same rules as **Manual Offers**; the ingestion module only orchestrates.

## Considered Options

- Registering sources in the database from the console: rejected for now. Feed locations, adapter settings and retailer and category mappings are deployment configuration, reviewed like code (credentials go in environment variables, never the file); only operational state (paused) lives in the database.
- Creating a separate Product for an uncertain match: rejected. GTIN and brand + MPN are unique per Product, so a separate Product would have to drop the identifiers that caused the doubt. Instead the offer is attached to the candidate Product, flagged for editorial review and never published until an **Editor** confirms it — the same state as an editor-flagged match. Records without any GTIN or MPN get their own Product and are flagged too.

## Consequences

- An uncertain imported offer appears in the console under the candidate Product. There is no tool yet to move an offer to a different Product; an Editor can only confirm it or leave it unpublished.
- A full feed is the source of truth for presence: an offer missing from it (including one rejected in that run) is marked out of stock until it reappears.
