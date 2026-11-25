// Benchmarks initial-catalog searchDeals latency against the p95 < 500 ms target.
//   npm run ops:bench-search
import { performance } from "node:perf_hooks";
import { closeDb } from "@/db/client";
import { searchDeals, type DealSearch } from "@/modules/catalog";

const SEARCH_P95_BUDGET_MS = 500;

const queries: DealSearch[] = [
  { sort: "recommended" },
  { query: "headphones" },
  { query: "jacket" },
  { query: "Lumio" },
  { categorySlug: "technology" },
  { categorySlug: "clothing", sort: "saving" },
  { retailerSlug: "northgate-electricals", sort: "newest" },
  { minPricePence: 1000, maxPricePence: 20000, availability: "in_stock" },
  { region: "england", sort: "recommended" },
  { query: "tv", minSavingPercent: 10 },
];

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index]!;
}

try {
  // Warm up connection pool and query plans once.
  await searchDeals({ sort: "recommended" });

  const samples: number[] = [];
  for (let round = 0; round < 3; round++) {
    for (const search of queries) {
      const start = performance.now();
      await searchDeals(search);
      samples.push(performance.now() - start);
    }
  }
  samples.sort((a, b) => a - b);
  const p50 = percentile(samples, 50);
  const p95 = percentile(samples, 95);
  const max = samples.at(-1) ?? 0;

  console.log(
    `searchDeals benchmark (${samples.length} queries): p50=${p50.toFixed(1)}ms, p95=${p95.toFixed(1)}ms, max=${max.toFixed(1)}ms (target p95 < ${SEARCH_P95_BUDGET_MS}ms)`,
  );
  if (p95 >= SEARCH_P95_BUDGET_MS) {
    console.error(`FAIL: p95 ${p95.toFixed(1)}ms exceeded budget ${SEARCH_P95_BUDGET_MS}ms`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await closeDb();
}
