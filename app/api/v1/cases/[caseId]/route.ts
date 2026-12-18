import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/shared/api/db";
import { authenticateApiRequest } from "@/shared/api/auth/session";
import { canDeleteCase, canEditCase, canReadCase } from "@/shared/lib/rbac";
import { isUuid, PatchCaseSchema } from "@/shared/lib/validation";
import { extractTraceId } from "@/shared/api/observability/trace";
import { getMetrics, recordHttpRequest } from "@/shared/api/observability/metrics";
import { problemResponse } from "@/shared/api/problem";
import { recordAudit } from "@/shared/api/audit";

const ROUTE = "/api/v1/cases/{caseId}";

function serializeCaseDetail(row: {
  id: string;
  number: string;
  title: string;
  description: string;
  category: string;
  status: string;
  openedAt: Date;
  createdAt: Date;
  updatedAt: Date;
  client: { name: string };
  lawyer: { name: string };
  events?: Array<{ id: string; kind: string; date: Date; title: string; description: string }>;
}) {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    description: row.description,
    category: row.category,
    status: row.status,
    clientName: row.client.name,
    lawyerName: row.lawyer.name,
    openedAt: row.openedAt.toISOString().slice(0, 10),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(row.events
      ? {
          events: row.events.map((e) => ({
            id: e.id,
            kind: e.kind,
            date: e.date.toISOString().slice(0, 10),
            title: e.title,
            description: e.description,
          })),
        }
      : {}),
  };
}

export async function GET(request: NextRequest, ctx: RouteContext<"/api/v1/cases/[caseId]">) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const { caseId } = await ctx.params;

  const actor = await authenticateApiRequest(request);
  if (!actor) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "401" });
    recordHttpRequest(ROUTE, "GET", 401, (performance.now() - started) / 1000);
    return problemResponse(401, "Требуется аутентификация", "Отсутствует действительная сессия или токен.", {
      traceId,
      headers: { "WWW-Authenticate": "Bearer" },
    });
  }

  if (!isUuid(caseId)) {
    recordHttpRequest(ROUTE, "GET", 400, (performance.now() - started) / 1000);
    return problemResponse(400, "Неверный идентификатор", "Поле caseId должно иметь формат UUID.", { traceId });
  }

  const row = await getDb().legalCase.findUnique({
    where: { id: caseId },
    include: { client: true, lawyer: true, members: true, events: { orderBy: { date: "asc" } } },
  });

  if (!row || !canReadCase(actor, row)) {
    // Identical 404 for missing, deleted, or foreign case (Report 2 & 3 BOLA protection)
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "404_bola" });
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "access.case_denied",
      outcome: "DENIED",
      resourceType: "LegalCase",
      resourceId: caseId,
      route: ROUTE,
      detail: row ? "Попытка чтения чужого или скрытого дела (BOLA отклонена с кодом 404)." : "Обращение к несуществующему caseId.",
    });
    recordHttpRequest(ROUTE, "GET", 404, (performance.now() - started) / 1000);
    return problemResponse(404, "Дело не найдено", "Запрошенное дело отсутствует или недоступно.", { traceId });
  }

  recordHttpRequest(ROUTE, "GET", 200, (performance.now() - started) / 1000);
  return NextResponse.json(serializeCaseDetail(row), { status: 200, headers: { "X-Request-ID": traceId } });
}

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/v1/cases/[caseId]">) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const { caseId } = await ctx.params;

  const actor = await authenticateApiRequest(request);
  if (!actor) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "401" });
    recordHttpRequest(ROUTE, "PATCH", 401, (performance.now() - started) / 1000);
    return problemResponse(401, "Требуется аутентификация", "Отсутствует действительная сессия или токен.", {
      traceId,
      headers: { "WWW-Authenticate": "Bearer" },
    });
  }

  if (!isUuid(caseId)) {
    recordHttpRequest(ROUTE, "PATCH", 400, (performance.now() - started) / 1000);
    return problemResponse(400, "Неверный идентификатор", "Поле caseId должно иметь формат UUID.", { traceId });
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    recordHttpRequest(ROUTE, "PATCH", 415, (performance.now() - started) / 1000);
    return problemResponse(415, "Неподдерживаемый формат тела", "Ожидается Content-Type: application/json.", { traceId });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    recordHttpRequest(ROUTE, "PATCH", 400, (performance.now() - started) / 1000);
    return problemResponse(400, "Некорректный JSON", "Синтаксическая ошибка в теле запроса.", { traceId });
  }

  const row = await getDb().legalCase.findUnique({
    where: { id: caseId },
    include: { client: true, lawyer: true, members: true },
  });

  if (!row || !canReadCase(actor, row)) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "404_bola" });
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "access.case_denied",
      outcome: "DENIED",
      resourceType: "LegalCase",
      resourceId: caseId,
      route: ROUTE,
      detail: "Попытка изменения чужого или несуществующего дела (возвращён 404).",
    });
    recordHttpRequest(ROUTE, "PATCH", 404, (performance.now() - started) / 1000);
    return problemResponse(404, "Дело не найдено", "Запрошенное дело отсутствует или недоступно.", { traceId });
  }

  if (!canEditCase(actor, row)) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "403" });
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "access.case_denied",
      outcome: "DENIED",
      resourceType: "LegalCase",
      resourceId: caseId,
      route: ROUTE,
      detail: `Роль ${actor.role} имеет доступ только на чтение к делу ${row.number}.`,
    });
    recordHttpRequest(ROUTE, "PATCH", 403, (performance.now() - started) / 1000);
    return problemResponse(403, "Доступ запрещён", "Редактирование параметров дела запрещено для вашей роли.", { traceId });
  }

  const parsed = PatchCaseSchema.safeParse(rawBody);
  if (!parsed.success) {
    recordHttpRequest(ROUTE, "PATCH", 422, (performance.now() - started) / 1000);
    const detail = parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
    return problemResponse(422, "Ошибка валидации", detail, { traceId });
  }

  const updated = await getDb().legalCase.update({
    where: { id: caseId },
    data: {
      ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
      ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
    },
    include: { client: true, lawyer: true },
  });

  await recordAudit({
    traceId,
    actorId: actor.id,
    actorSub: actor.oidcSub,
    actorRole: actor.role,
    event: "case.updated",
    outcome: "ALLOWED",
    resourceType: "LegalCase",
    resourceId: caseId,
    route: ROUTE,
    detail: `Обновлены поля дела ${updated.number}: ${Object.keys(parsed.data).join(", ")}.`,
  });

  recordHttpRequest(ROUTE, "PATCH", 200, (performance.now() - started) / 1000);
  return NextResponse.json(serializeCaseDetail(updated), { status: 200, headers: { "X-Request-ID": traceId } });
}

export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/v1/cases/[caseId]">) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const { caseId } = await ctx.params;

  const actor = await authenticateApiRequest(request);
  if (!actor) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "401" });
    recordHttpRequest(ROUTE, "DELETE", 401, (performance.now() - started) / 1000);
    return problemResponse(401, "Требуется аутентификация", "Отсутствует действительная сессия или токен.", {
      traceId,
      headers: { "WWW-Authenticate": "Bearer" },
    });
  }

  if (!isUuid(caseId)) {
    recordHttpRequest(ROUTE, "DELETE", 400, (performance.now() - started) / 1000);
    return problemResponse(400, "Неверный идентификатор", "Поле caseId должно иметь формат UUID.", { traceId });
  }

  const row = await getDb().legalCase.findUnique({
    where: { id: caseId },
    include: { members: true },
  });

  if (!row || !canReadCase(actor, row)) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "404_bola" });
    recordHttpRequest(ROUTE, "DELETE", 404, (performance.now() - started) / 1000);
    return problemResponse(404, "Дело не найдено", "Запрошенное дело отсутствует или уже скрыто.", { traceId });
  }

  if (!canDeleteCase(actor, row)) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "403" });
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "access.case_denied",
      outcome: "DENIED",
      resourceType: "LegalCase",
      resourceId: caseId,
      route: ROUTE,
      detail: "Попытка удаления дела без прав владельца.",
    });
    recordHttpRequest(ROUTE, "DELETE", 403, (performance.now() - started) / 1000);
    return problemResponse(403, "Доступ запрещён", "Скрывать дело может только ответственный юрист-владелец.", { traceId });
  }

  // Soft-delete per Report 2: archive & mail originals remain intact
  await getDb().legalCase.update({
    where: { id: caseId },
    data: { deletedAt: new Date() },
  });

  await recordAudit({
    traceId,
    actorId: actor.id,
    actorSub: actor.oidcSub,
    actorRole: actor.role,
    event: "case.soft_deleted",
    outcome: "ALLOWED",
    resourceType: "LegalCase",
    resourceId: caseId,
    route: ROUTE,
    detail: `Дело ${row.number} переведено в скрытый архив (soft-delete); оригиналы в архиве и почте сохранены.`,
  });

  recordHttpRequest(ROUTE, "DELETE", 204, (performance.now() - started) / 1000);
  return new NextResponse(null, { status: 204, headers: { "X-Request-ID": traceId } });
}
