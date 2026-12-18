import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/shared/api/db";
import { getCurrentActor } from "@/shared/api/auth/session";
import { canManageAdmin } from "@/shared/lib/rbac";
import { extractTraceId } from "@/shared/api/observability/trace";
import { recordAudit } from "@/shared/api/audit";
import { getMetrics, getMetricsSnapshot } from "@/shared/api/observability/metrics";
import { getOutageState } from "@/shared/api/settings";
import { checkArchiveHealth } from "@/shared/api/adapters/archive-adapter";
import { checkMailHealth } from "@/shared/api/adapters/mail-adapter";
import { WorkspaceShell } from "@/widgets/workspace-shell";
import { AdminConsole, AdminForbidden, type AdminInitialData } from "@/_pages/admin";

export const metadata = { title: "Администрирование и наблюдаемость" };

export default async function Page() {
  const actor = await getCurrentActor();
  if (!actor) {
    redirect("/login?returnTo=/admin");
  }

  const traceId = extractTraceId(await headers());
  if (!canManageAdmin(actor)) {
    getMetrics().authAccessDeniedTotal.inc({ route: "/admin", reason: "403" });
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "access.admin_denied",
      outcome: "DENIED",
      resourceType: "AdminConsole",
      route: "/admin",
      detail: `Попытка открытия /admin с ролью ${actor.role} отклонена (403).`,
    });
    return (
      <WorkspaceShell actor={actor} isAdmin>
        <AdminForbidden />
      </WorkspaceShell>
    );
  }

  const db = getDb();
  const now = new Date();
  const [users, cases, auditLogs, outages, archiveHealth, mailHealth, metricsSnapshot] = await Promise.all([
    db.lawyer.findMany({
      include: { sessions: { where: { revokedAt: null, expiresAt: { gt: now } }, select: { id: true } } },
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
    db.auditLog.findMany({ orderBy: { ts: "desc" }, take: 40 }),
    getOutageState(),
    checkArchiveHealth(traceId),
    checkMailHealth(traceId),
    getMetricsSnapshot(),
  ]);

  const initial: AdminInitialData = {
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
  };

  return (
    <WorkspaceShell actor={actor} isAdmin>
      <AdminConsole initial={initial} currentAdminId={actor.id} />
    </WorkspaceShell>
  );
}
