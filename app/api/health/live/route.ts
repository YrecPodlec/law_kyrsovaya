import { NextResponse, type NextRequest } from "next/server";
import { APP_VERSION } from "@/shared/api/observability/metrics";
import { extractTraceId } from "@/shared/api/observability/trace";

/**
 * Kubernetes livenessProbe endpoint.
 * Intentionally does NOT call PostgreSQL or external adapters to prevent cascading restarts.
 */
export async function GET(request: NextRequest) {
  const traceId = extractTraceId(request.headers);
  return NextResponse.json(
    {
      status: "ok",
      service: "pravo-web",
      version: APP_VERSION,
      timestamp: new Date().toISOString(),
    },
    { status: 200, headers: { "X-Request-ID": traceId, "Cache-Control": "no-store" } },
  );
}
