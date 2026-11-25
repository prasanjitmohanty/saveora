import { checkSystemHealth } from "@/modules/ops";

const headers = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Type": "application/json; charset=utf-8",
};

/**
 * First-party availability check for 99.9% monthly SLO monitoring.
 * Returns 200 when first-party app + PostgreSQL are healthy (even if external
 * feeds report degraded status separately under `external.feeds`), and 503
 * only when first-party database readiness fails.
 */
export async function GET() {
  const health = await checkSystemHealth();
  return new Response(JSON.stringify(health), {
    status: health.status === "ok" ? 200 : 503,
    headers,
  });
}
