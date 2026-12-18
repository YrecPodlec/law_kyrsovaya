import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/shared/api/db";
import { APP_VERSION, getMetrics } from "@/shared/api/observability/metrics";
import { extractTraceId } from "@/shared/api/observability/trace";
import { checkArchiveHealth } from "@/shared/api/adapters/archive-adapter";
import { checkMailHealth } from "@/shared/api/adapters/mail-adapter";

/**
 * Kubernetes readinessProbe endpoint.
 * Checks PostgreSQL connectivity (blocking for readiness).
 * External archive & mail status are reported for visibility without failing readiness (graceful degradation).
 */
export async function GET(request: NextRequest) {
  const traceId = extractTraceId(request.headers);
  const metrics = getMetrics();
  const dbStart = performance.now();
  let dbHealthy = false;

  try {
    await getDb().$queryRaw`SELECT 1`;
    dbHealthy = true;
    metrics.dependencyDurationSeconds.observe({ target: "db" }, (performance.now() - dbStart) / 1000);
  } catch {
    metrics.dependencyErrorsTotal.inc({ target: "db", error_type: "connection_failed" });
  }

  const [archive, mail] = await Promise.all([
    checkArchiveHealth(traceId),
    checkMailHealth(traceId),
  ]);

  const status = dbHealthy ? 200 : 503;
  return NextResponse.json(
    {
      status: dbHealthy ? (archive.status === "up" && mail.status === "up" ? "ready" : "degraded") : "not_ready",
      service: "pravo-web",
      version: APP_VERSION,
      checks: {
        database: { status: dbHealthy ? "up" : "down" },
        archive,
        mail,
      },
      timestamp: new Date().toISOString(),
    },
    { status, headers: { "X-Request-ID": traceId, "Cache-Control": "no-store" } },
  );
}
