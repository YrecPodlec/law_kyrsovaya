import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiRequest } from "@/shared/api/auth/session";
import { extractTraceId } from "@/shared/api/observability/trace";
import { getMetrics, recordHttpRequest } from "@/shared/api/observability/metrics";
import { problemResponse } from "@/shared/api/problem";

export async function GET(request: NextRequest) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const actor = await authenticateApiRequest(request);

  if (!actor) {
    getMetrics().authAccessDeniedTotal.inc({ route: "/api/me", reason: "401" });
    recordHttpRequest("/api/me", "GET", 401, (performance.now() - started) / 1000);
    return problemResponse(401, "Требуется аутентификация", "Действительная сессия или токен доступа отсутствуют.", {
      traceId,
      headers: { "WWW-Authenticate": "Bearer" },
    });
  }

  recordHttpRequest("/api/me", "GET", 200, (performance.now() - started) / 1000);
  return NextResponse.json(
    {
      sub: actor.oidcSub,
      name: actor.name,
      email: actor.email,
      role: actor.role,
      adGroup: actor.adGroup,
    },
    { status: 200, headers: { "X-Request-ID": traceId } },
  );
}
