import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/shared/api/db";
import { authenticateApiRequest } from "@/shared/api/auth/session";
import { canEditCase, canReadCase } from "@/shared/lib/rbac";
import { CreateEventSchema, isUuid } from "@/shared/lib/validation";
import { extractTraceId } from "@/shared/api/observability/trace";
import { getMetrics, recordHttpRequest } from "@/shared/api/observability/metrics";
import { problemResponse } from "@/shared/api/problem";
import { recordAudit } from "@/shared/api/audit";

const ROUTE = "/api/v1/cases/{caseId}/events";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/v1/cases/[caseId]/events">) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const { caseId } = await ctx.params;

  const actor = await authenticateApiRequest(request);
  if (!actor) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "401" });
    recordHttpRequest(ROUTE, "POST", 401, (performance.now() - started) / 1000);
    return problemResponse(401, "Требуется аутентификация", "Выполните вход для добавления событий таймлайна.", { traceId });
  }

  if (!isUuid(caseId)) {
    recordHttpRequest(ROUTE, "POST", 400, (performance.now() - started) / 1000);
    return problemResponse(400, "Неверный идентификатор", "Поле caseId должно иметь формат UUID.", { traceId });
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    recordHttpRequest(ROUTE, "POST", 415, (performance.now() - started) / 1000);
    return problemResponse(415, "Неподдерживаемый формат тела", "Ожидается application/json.", { traceId });
  }

  const legalCase = await getDb().legalCase.findUnique({ where: { id: caseId }, include: { members: true } });
  if (!legalCase || !canReadCase(actor, legalCase)) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "404_bola" });
    recordHttpRequest(ROUTE, "POST", 404, (performance.now() - started) / 1000);
    return problemResponse(404, "Дело не найдено", "Дело отсутствует или недоступно.", { traceId });
  }

  if (!canEditCase(actor, legalCase)) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "403" });
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "access.case_denied",
      outcome: "DENIED",
      resourceType: "CaseEvent",
      resourceId: caseId,
      route: ROUTE,
      detail: `Запрещено добавление события таймлайна ролью ${actor.role}.`,
    });
    recordHttpRequest(ROUTE, "POST", 403, (performance.now() - started) / 1000);
    return problemResponse(403, "Доступ запрещён", "Добавлять сроки и события может только редактор дела.", { traceId });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    recordHttpRequest(ROUTE, "POST", 400, (performance.now() - started) / 1000);
    return problemResponse(400, "Некорректный JSON", "Ошибка синтаксиса JSON.", { traceId });
  }

  const parsed = CreateEventSchema.safeParse(body);
  if (!parsed.success) {
    recordHttpRequest(ROUTE, "POST", 422, (performance.now() - started) / 1000);
    const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    return problemResponse(422, "Ошибка валидации", detail, { traceId });
  }

  const event = await getDb().caseEvent.create({
    data: {
      caseId,
      kind: parsed.data.kind,
      date: new Date(parsed.data.date),
      title: parsed.data.title,
      description: parsed.data.description,
    },
  });

  await recordAudit({
    traceId,
    actorId: actor.id,
    actorSub: actor.oidcSub,
    actorRole: actor.role,
    event: "case.event_added",
    outcome: "ALLOWED",
    resourceType: "CaseEvent",
    resourceId: event.id,
    route: ROUTE,
    detail: `Добавлено событие «${event.title}» (${parsed.data.date}) в дело ${legalCase.number}.`,
  });

  recordHttpRequest(ROUTE, "POST", 201, (performance.now() - started) / 1000);
  return NextResponse.json(
    {
      id: event.id,
      kind: event.kind,
      date: event.date.toISOString().slice(0, 10),
      title: event.title,
      description: event.description,
    },
    { status: 201, headers: { "X-Request-ID": traceId } },
  );
}
