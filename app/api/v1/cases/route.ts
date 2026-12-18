import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/shared/api/db";
import { authenticateApiRequest } from "@/shared/api/auth/session";
import { canCreateCase, canReadCase } from "@/shared/lib/rbac";
import { CreateCaseSchema } from "@/shared/lib/validation";
import { extractTraceId } from "@/shared/api/observability/trace";
import { getMetrics, recordHttpRequest } from "@/shared/api/observability/metrics";
import { problemResponse } from "@/shared/api/problem";
import { recordAudit } from "@/shared/api/audit";

const ROUTE = "/api/v1/cases";

function serializeCaseSummary(row: {
  id: string;
  number: string;
  title: string;
  status: string;
  category: string;
  openedAt: Date;
  createdAt: Date;
  updatedAt: Date;
  client: { name: string };
  lawyer: { name: string };
}) {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    status: row.status,
    category: row.category,
    clientName: row.client.name,
    lawyerName: row.lawyer.name,
    openedAt: row.openedAt.toISOString().slice(0, 10),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function GET(request: NextRequest) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const actor = await authenticateApiRequest(request);

  if (!actor) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "401" });
    recordHttpRequest(ROUTE, "GET", 401, (performance.now() - started) / 1000);
    return problemResponse(401, "Требуется аутентификация", "Передайте cookie сессии или Bearer-токен доступа.", {
      traceId,
      headers: { "WWW-Authenticate": "Bearer" },
    });
  }

  try {
    const statusFilter = request.nextUrl.searchParams.get("status");
    const rows = await getDb().legalCase.findMany({
      where: {
        deletedAt: null,
        ...(statusFilter === "IN_PROGRESS" || statusFilter === "ON_HOLD" || statusFilter === "CLOSED"
          ? { status: statusFilter }
          : {}),
        OR: [{ lawyerId: actor.id }, { members: { some: { lawyerId: actor.id } } }],
      },
      include: { client: true, lawyer: true, members: true },
      orderBy: { number: "asc" },
    });

    // Double-check BOLA & strict DTO projection (no internal/mail/archive bodies in list)
    const data = rows.filter((row) => canReadCase(actor, row)).map(serializeCaseSummary);

    recordHttpRequest(ROUTE, "GET", 200, (performance.now() - started) / 1000);
    return NextResponse.json(data, { status: 200, headers: { "X-Request-ID": traceId } });
  } catch (err) {
    recordHttpRequest(ROUTE, "GET", 500, (performance.now() - started) / 1000, "db_error");
    return problemResponse(500, "Внутренняя ошибка сервера", err instanceof Error ? err.message : "Ошибка БД", { traceId });
  }
}

export async function POST(request: NextRequest) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const actor = await authenticateApiRequest(request);

  if (!actor) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "401" });
    recordHttpRequest(ROUTE, "POST", 401, (performance.now() - started) / 1000);
    return problemResponse(401, "Требуется аутентификация", "Для создания дела выполните корпоративный вход.", {
      traceId,
      headers: { "WWW-Authenticate": "Bearer" },
    });
  }

  if (!canCreateCase(actor)) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "403" });
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "access.case_denied",
      outcome: "DENIED",
      resourceType: "LegalCase",
      route: ROUTE,
      detail: `Роль ${actor.role} не имеет права создавать новые дела.`,
    });
    recordHttpRequest(ROUTE, "POST", 403, (performance.now() - started) / 1000);
    return problemResponse(403, "Недостаточно прав", "Создавать новые дела могут только сотрудники с ролью Юрист.", { traceId });
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    recordHttpRequest(ROUTE, "POST", 415, (performance.now() - started) / 1000);
    return problemResponse(415, "Неподдерживаемый формат тела", "Ожидается Content-Type: application/json.", { traceId });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    recordHttpRequest(ROUTE, "POST", 400, (performance.now() - started) / 1000);
    return problemResponse(400, "Некорректный JSON", "Не удалось разобрать тело запроса.", { traceId });
  }

  const parsed = CreateCaseSchema.safeParse(rawBody);
  if (!parsed.success) {
    recordHttpRequest(ROUTE, "POST", 422, (performance.now() - started) / 1000);
    const detail = parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
    return problemResponse(422, "Ошибка валидации", detail, { traceId });
  }

  try {
    const db = getDb();
    const created = await db.$transaction(async (tx) => {
      const count = await tx.legalCase.count();
      const nextNum = `CASE-${String(count + 1).padStart(3, "0")}`;

      let client = await tx.client.findFirst({ where: { name: parsed.data.clientName } });
      if (!client) {
        client = await tx.client.create({
          data: {
            name: parsed.data.clientName,
            inn: parsed.data.clientInn ?? null,
          },
        });
      }

      const today = new Date();
      const legalCase = await tx.legalCase.create({
        data: {
          number: nextNum,
          title: parsed.data.title,
          description: parsed.data.description,
          category: parsed.data.category,
          status: parsed.data.status ?? "IN_PROGRESS",
          openedAt: today,
          clientId: client.id,
          lawyerId: actor.id,
          members: {
            create: { lawyerId: actor.id, access: "OWNER" },
          },
          events: {
            create: {
              kind: "OPENED",
              date: today,
              title: "Открытие дела",
              description: "Карточка дела создана ответственным юристом в системе «ПРАВО».",
            },
          },
        },
        include: { client: true, lawyer: true },
      });

      return legalCase;
    });

    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "case.created",
      outcome: "ALLOWED",
      resourceType: "LegalCase",
      resourceId: created.id,
      route: ROUTE,
      detail: `Создано дело ${created.number}.`,
    });

    recordHttpRequest(ROUTE, "POST", 201, (performance.now() - started) / 1000);
    return NextResponse.json(serializeCaseSummary(created), {
      status: 201,
      headers: {
        Location: `/api/v1/cases/${created.id}`,
        "X-Request-ID": traceId,
      },
    });
  } catch (err) {
    recordHttpRequest(ROUTE, "POST", 500, (performance.now() - started) / 1000, "db_error");
    return problemResponse(500, "Ошибка создания дела", err instanceof Error ? err.message : "Ошибка БД", { traceId });
  }
}
