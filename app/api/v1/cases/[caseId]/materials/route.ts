import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/shared/api/db";
import { authenticateApiRequest } from "@/shared/api/auth/session";
import { canEditCase, canReadCase } from "@/shared/lib/rbac";
import { isUuid, LinkMaterialSchema } from "@/shared/lib/validation";
import { extractTraceId } from "@/shared/api/observability/trace";
import { getMetrics, recordHttpRequest } from "@/shared/api/observability/metrics";
import { problemResponse } from "@/shared/api/problem";
import { recordAudit } from "@/shared/api/audit";
import { listArchiveCatalog } from "@/shared/api/adapters/archive-adapter";
import { listCorporateMail } from "@/shared/api/adapters/mail-adapter";

const ROUTE = "/api/v1/cases/{caseId}/materials";

export async function POST(request: NextRequest, ctx: RouteContext<"/api/v1/cases/[caseId]/materials">) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const { caseId } = await ctx.params;

  const actor = await authenticateApiRequest(request);
  if (!actor) {
    getMetrics().authAccessDeniedTotal.inc({ route: ROUTE, reason: "401" });
    recordHttpRequest(ROUTE, "POST", 401, (performance.now() - started) / 1000);
    return problemResponse(401, "Требуется аутентификация", "Выполните вход для привязки материалов.", { traceId });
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
      resourceType: "CaseMaterial",
      resourceId: caseId,
      route: ROUTE,
      detail: `Роль ${actor.role} не может привязывать материалы к делу ${legalCase.number}.`,
    });
    recordHttpRequest(ROUTE, "POST", 403, (performance.now() - started) / 1000);
    return problemResponse(403, "Доступ запрещён", "Привязка материалов разрешена только юристу-редактору дела.", { traceId });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    recordHttpRequest(ROUTE, "POST", 400, (performance.now() - started) / 1000);
    return problemResponse(400, "Некорректный JSON", "Ошибка разбора тела запроса.", { traceId });
  }

  const parsed = LinkMaterialSchema.safeParse(body);
  if (!parsed.success) {
    recordHttpRequest(ROUTE, "POST", 422, (performance.now() - started) / 1000);
    const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    return problemResponse(422, "Ошибка валидации", detail, { traceId });
  }

  const db = getDb();

  if (parsed.data.type === "document") {
    const docInput = parsed.data;
    const catalog = await listArchiveCatalog(traceId);
    if (!catalog.available) {
      recordHttpRequest(ROUTE, "POST", 503, (performance.now() - started) / 1000, "archive_unavailable");
      return problemResponse(503, "Архив недоступен", catalog.degradedReason ?? "Не удалось проверить оригинал в архиве.", { traceId });
    }
    const found = catalog.items.find((item) => item.externalId === docInput.externalId);
    if (!found) {
      recordHttpRequest(ROUTE, "POST", 404, (performance.now() - started) / 1000);
      return problemResponse(404, "Документ не найден в архиве", "Указанный externalId отсутствует в индексе файлового архива.", { traceId });
    }

    // Idempotent check per Report 2: repeated link returns existing binding without duplicate
    const existing = await db.document.findUnique({
      where: { caseId_sourceKey_externalId: { caseId, sourceKey: "archive-fs", externalId: found.externalId } },
    });
    if (existing) {
      recordHttpRequest(ROUTE, "POST", 200, (performance.now() - started) / 1000);
      return NextResponse.json({ id: existing.id, externalId: existing.externalId, duplicated: true }, { status: 200, headers: { "X-Request-ID": traceId } });
    }

    const created = await db.document.create({
      data: {
        caseId,
        folderId: parsed.data.folderId ?? found.folderId,
        name: found.name,
        format: found.format,
        sizeLabel: found.sizeLabel,
        mimeType: found.mimeType,
        sourceKey: "archive-fs",
        externalId: found.externalId,
        documentVersion: found.version,
        updatedAtSource: new Date(found.updatedAt),
        linkedById: actor.id,
      },
    });

    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "case.material_linked",
      outcome: "ALLOWED",
      resourceType: "Document",
      resourceId: found.externalId,
      route: ROUTE,
      detail: `Привязан документ архива ${found.externalId} к делу ${legalCase.number}.`,
    });

    recordHttpRequest(ROUTE, "POST", 201, (performance.now() - started) / 1000);
    return NextResponse.json({ id: created.id, externalId: created.externalId, duplicated: false }, { status: 201, headers: { "X-Request-ID": traceId } });
  }

  // Email binding
  const emailInput = parsed.data;
  const mail = await listCorporateMail(traceId);
  if (!mail.available) {
    recordHttpRequest(ROUTE, "POST", 503, (performance.now() - started) / 1000, "mail_unavailable");
    return problemResponse(503, "Почта недоступна", mail.degradedReason ?? "Не удалось проверить оригинал письма на почтовом сервере.", { traceId });
  }
  const foundEmail = mail.messages.find((m) => m.externalMessageId === emailInput.externalMessageId);
  if (!foundEmail) {
    recordHttpRequest(ROUTE, "POST", 404, (performance.now() - started) / 1000);
    return problemResponse(404, "Письмо не найдено", "Указанный Message-ID отсутствует в корпоративном почтовом ящике.", { traceId });
  }

  const existingEmail = await db.email.findUnique({
    where: { caseId_sourceKey_externalMessageId: { caseId, sourceKey: "mail", externalMessageId: foundEmail.externalMessageId } },
  });
  if (existingEmail) {
    recordHttpRequest(ROUTE, "POST", 200, (performance.now() - started) / 1000);
    return NextResponse.json(
      { id: existingEmail.id, externalMessageId: existingEmail.externalMessageId, duplicated: true },
      { status: 200, headers: { "X-Request-ID": traceId } },
    );
  }

  const createdEmail = await db.email.create({
    data: {
      caseId,
      category: parsed.data.category ?? foundEmail.category,
      sourceKey: "mail",
      externalMessageId: foundEmail.externalMessageId,
      externalThreadId: foundEmail.externalThreadId,
      subject: foundEmail.subject,
      sender: foundEmail.sender,
      participants: foundEmail.participants,
      receivedAt: new Date(foundEmail.receivedAt),
      linkedById: actor.id,
    },
  });

  await recordAudit({
    traceId,
    actorId: actor.id,
    actorSub: actor.oidcSub,
    actorRole: actor.role,
    event: "case.material_linked",
    outcome: "ALLOWED",
    resourceType: "Email",
    resourceId: foundEmail.externalMessageId,
    route: ROUTE,
    detail: `Привязано письмо ${foundEmail.externalMessageId} к делу ${legalCase.number}.`,
  });

  recordHttpRequest(ROUTE, "POST", 201, (performance.now() - started) / 1000);
  return NextResponse.json(
    { id: createdEmail.id, externalMessageId: createdEmail.externalMessageId, duplicated: false },
    { status: 201, headers: { "X-Request-ID": traceId } },
  );
}
