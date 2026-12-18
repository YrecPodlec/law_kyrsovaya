import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/shared/api/db";
import { authenticateApiRequest, revokeAllUserSessions } from "@/shared/api/auth/session";
import { adGroupForRole, canManageAdmin } from "@/shared/lib/rbac";
import { extractTraceId } from "@/shared/api/observability/trace";
import { getMetrics, recordHttpRequest } from "@/shared/api/observability/metrics";
import { problemResponse } from "@/shared/api/problem";
import { recordAudit } from "@/shared/api/audit";

const ROUTE = "/api/v1/admin/users/{userId}";

const PatchUserSchema = z
  .object({
    isActive: z.boolean().optional(),
    role: z.enum(["LAWYER", "ASSISTANT", "ADMIN"]).optional(),
  })
  .strict()
  .refine((v) => v.isActive !== undefined || v.role !== undefined, { message: "Укажите isActive или role." });

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/v1/admin/users/[userId]">) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const { userId } = await ctx.params;

  const actor = await authenticateApiRequest(request);
  if (!actor) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "401" });
    recordHttpRequest(ROUTE, "PATCH", 401, (performance.now() - started) / 1000);
    return problemResponse(401, "Требуется аутентификация", "Войдите под администратором.", { traceId });
  }
  if (!canManageAdmin(actor)) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "403" });
    recordHttpRequest(ROUTE, "PATCH", 403, (performance.now() - started) / 1000);
    return problemResponse(403, "Доступ запрещён", "Требуется роль ADMIN.", { traceId });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return problemResponse(400, "Некорректный JSON", "Ошибка синтаксиса.", { traceId });
  }

  const parsed = PatchUserSchema.safeParse(body);
  if (!parsed.success) {
    return problemResponse(422, "Ошибка валидации", parsed.error.issues.map((i) => i.message).join("; "), { traceId });
  }

  const target = await getDb().lawyer.findUnique({ where: { id: userId } });
  if (!target) {
    return problemResponse(404, "Сотрудник не найден", "Учётная запись отсутствует.", { traceId });
  }

  if (target.id === actor.id && parsed.data.isActive === false) {
    return problemResponse(422, "Операция отклонена", "Администратор не может заблокировать собственную активную учётную запись.", { traceId });
  }

  const updated = await getDb().lawyer.update({
    where: { id: userId },
    data: {
      ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      ...(parsed.data.role !== undefined ? { role: parsed.data.role, adGroup: adGroupForRole(parsed.data.role) } : {}),
    },
  });

  let revokedSessions = 0;
  if (parsed.data.isActive === false) {
    revokedSessions = await revokeAllUserSessions(userId);
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "admin.user_offboarded",
      outcome: "ALLOWED",
      resourceType: "Lawyer",
      resourceId: updated.oidcSub,
      route: ROUTE,
      detail: `Учётная запись ${updated.oidcSub} заблокирована (оффбординг). Отозвано активных сессий: ${revokedSessions}.`,
    });
  } else {
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "admin.user_updated",
      outcome: "ALLOWED",
      resourceType: "Lawyer",
      resourceId: updated.oidcSub,
      route: ROUTE,
      detail: `Обновлены параметры ${updated.oidcSub}: isActive=${updated.isActive}, role=${updated.role} (${updated.adGroup}).`,
    });
  }

  recordHttpRequest(ROUTE, "PATCH", 200, (performance.now() - started) / 1000);
  return NextResponse.json(
    {
      id: updated.id,
      oidcSub: updated.oidcSub,
      isActive: updated.isActive,
      role: updated.role,
      adGroup: updated.adGroup,
      revokedSessions,
    },
    { status: 200, headers: { "X-Request-ID": traceId } },
  );
}
