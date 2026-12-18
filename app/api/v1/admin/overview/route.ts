import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/shared/api/db";
import { authenticateApiRequest } from "@/shared/api/auth/session";
import { canManageAdmin } from "@/shared/lib/rbac";
import { extractTraceId } from "@/shared/api/observability/trace";
import { getMetrics, getMetricsSnapshot, recordHttpRequest } from "@/shared/api/observability/metrics";
import { problemResponse } from "@/shared/api/problem";
import { getOutageState } from "@/shared/api/settings";
import { checkArchiveHealth } from "@/shared/api/adapters/archive-adapter";
import { checkMailHealth } from "@/shared/api/adapters/mail-adapter";

const ROUTE = "/api/v1/admin/overview";

export async function GET(request: NextRequest) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const actor = await authenticateApiRequest(request);

  if (!actor) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "401" });
    recordHttpRequest(ROUTE, "GET", 401, (performance.now() - started) / 1000);
    return problemResponse(401, "Требуется аутентификация", "Войдите под учётной записью администратора.", { traceId });
  }

  if (!canManageAdmin(actor)) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "403" });
    recordHttpRequest(ROUTE, "GET", 403, (performance.now() - started) / 1000);
    return problemResponse(403, "Доступ запрещён", "Раздел администрирования доступен только группе PRAVO_ADMINS.", { traceId });
  }

  const db = getDb();
  const now = new Date();
  const [users, cases, auditLogs, outages, archiveHealth, mailHealth, metricsSnapshot] = await Promise.all([
    db.lawyer.findMany({
      include: {
        sessions: { where: { revokedAt: null, expiresAt: { gt: now } }, select: { id: true } },
      },
      orderBy: [{ role: "asc" }, { name: "asc" }],
    }),
    db.legalCase.findMany({
      where: { deletedAt: null },
      include: {
        client: { select: { name: true } },
        lawyer: { select: { id: true, name: true } },
        members: { include: { lawyer: { select: { id: true, name: true, role: true } } } },
      },
      orderBy: { number: "asc" },
    }),
    db.auditLog.findMany({
      orderBy: { ts: "desc" },
      take: 40,
    }),
    getOutageState(),
    checkArchiveHealth(traceId),
    checkMailHealth(traceId),
    getMetricsSnapshot(),
  ]);

  recordHttpRequest(ROUTE, "GET", 200, (performance.now() - started) / 1000);
  return NextResponse.json(
    {
      users: users.map((u) => ({
        id: u.id,
        oidcSub: u.oidcSub,
        name: u.name,
        email: u.email,
        role: u.role,
        adGroup: u.adGroup,
        isActive: u.isActive,
        activeSessions: u.sessions.length,
      })),
      cases: cases.map((c) => ({
        id: c.id,
        number: c.number,
        title: c.title,
        status: c.status,
        clientName: c.client.name,
        ownerId: c.lawyer.id,
        ownerName: c.lawyer.name,
        members: c.members.map((m) => ({
          lawyerId: m.lawyer.id,
          name: m.lawyer.name,
          role: m.lawyer.role,
          access: m.access,
        })),
      })),
      auditLogs: auditLogs.map((a) => ({
        id: a.id,
        ts: a.ts.toISOString(),
        traceId: a.traceId,
        actorSub: a.actorSub,
        actorRole: a.actorRole,
        event: a.event,
        outcome: a.outcome,
        resourceType: a.resourceType,
        resourceId: a.resourceId,
        route: a.route,
        detail: a.detail,
      })),
      outages,
      health: {
        database: { status: "up" },
        archive: archiveHealth,
        mail: mailHealth,
      },
      metrics: metricsSnapshot,
    },
    { status: 200, headers: { "X-Request-ID": traceId } },
  );
}
