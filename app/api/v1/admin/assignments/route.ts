import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/shared/api/db";
import { authenticateApiRequest } from "@/shared/api/auth/session";
import { canManageAdmin } from "@/shared/lib/rbac";
import { extractTraceId } from "@/shared/api/observability/trace";
import { getMetrics, recordHttpRequest } from "@/shared/api/observability/metrics";
import { problemResponse } from "@/shared/api/problem";
import { recordAudit } from "@/shared/api/audit";

const ROUTE = "/api/v1/admin/assignments";

const AssignSchema = z
  .object({
    caseId: z.string().uuid(),
    lawyerId: z.string().min(1),
    access: z.enum(["EDITOR", "VIEWER"]),
  })
  .strict();

const RemoveSchema = z
  .object({
    caseId: z.string().uuid(),
    lawyerId: z.string().min(1),
  })
  .strict();

export async function POST(request: NextRequest) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const actor = await authenticateApiRequest(request);

  if (!actor) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "401" });
    return problemResponse(401, "Требуется аутентификация", "Войдите под администратором.", { traceId });
  }
  if (!canManageAdmin(actor)) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "403" });
    return problemResponse(403, "Доступ запрещён", "Требуется роль ADMIN.", { traceId });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return problemResponse(400, "Некорректный JSON", "Ошибка разбора тела.", { traceId });
  }
  const parsed = AssignSchema.safeParse(body);
  if (!parsed.success) {
    return problemResponse(422, "Ошибка валидации", parsed.error.issues.map((i) => i.message).join("; "), { traceId });
  }

  const membership = await getDb().caseMember.upsert({
    where: { caseId_lawyerId: { caseId: parsed.data.caseId, lawyerId: parsed.data.lawyerId } },
    update: { access: parsed.data.access },
    create: parsed.data,
  });

  await recordAudit({
    traceId,
    actorId: actor.id,
    actorSub: actor.oidcSub,
    actorRole: actor.role,
    event: "admin.case_member_assigned",
    outcome: "ALLOWED",
    resourceType: "CaseMember",
    resourceId: `${parsed.data.caseId}:${parsed.data.lawyerId}`,
    route: ROUTE,
    detail: `Назначен доступ ${parsed.data.access} на дело ${parsed.data.caseId}.`,
  });

  recordHttpRequest(ROUTE, "POST", 200, (performance.now() - started) / 1000);
  return NextResponse.json(membership, { status: 200, headers: { "X-Request-ID": traceId } });
}

export async function DELETE(request: NextRequest) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const actor = await authenticateApiRequest(request);

  if (!actor) return problemResponse(401, "Требуется аутентификация", "Войдите под администратором.", { traceId });
  if (!canManageAdmin(actor)) return problemResponse(403, "Доступ запрещён", "Требуется роль ADMIN.", { traceId });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return problemResponse(400, "Некорректный JSON", "Ошибка разбора тела.", { traceId });
  }
  const parsed = RemoveSchema.safeParse(body);
  if (!parsed.success) {
    return problemResponse(422, "Ошибка валидации", parsed.error.issues.map((i) => i.message).join("; "), { traceId });
  }

  await getDb().caseMember.deleteMany({
    where: { caseId: parsed.data.caseId, lawyerId: parsed.data.lawyerId, access: { not: "OWNER" } },
  });

  await recordAudit({
    traceId,
    actorId: actor.id,
    actorSub: actor.oidcSub,
    actorRole: actor.role,
    event: "admin.case_member_revoked",
    outcome: "ALLOWED",
    resourceType: "CaseMember",
    resourceId: `${parsed.data.caseId}:${parsed.data.lawyerId}`,
    route: ROUTE,
    detail: `Отозван доступ к делу ${parsed.data.caseId}.`,
  });

  recordHttpRequest(ROUTE, "DELETE", 200, (performance.now() - started) / 1000);
  return NextResponse.json({ status: "revoked" }, { status: 200, headers: { "X-Request-ID": traceId } });
}
