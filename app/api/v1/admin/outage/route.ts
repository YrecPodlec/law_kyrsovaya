import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { authenticateApiRequest } from "@/shared/api/auth/session";
import { canManageAdmin } from "@/shared/lib/rbac";
import { extractTraceId } from "@/shared/api/observability/trace";
import { getMetrics, recordHttpRequest } from "@/shared/api/observability/metrics";
import { problemResponse } from "@/shared/api/problem";
import { setOutageSimulated } from "@/shared/api/settings";
import { recordAudit } from "@/shared/api/audit";
import { seedMailpitFromApp, sendLiveDemoEmail } from "@/shared/api/adapters/mail-adapter";

const ROUTE = "/api/v1/admin/outage";

const OutageActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("toggle"),
      target: z.enum(["mail_outage", "archive_outage"]),
      enabled: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal("send_test_email"),
      subject: z.string().trim().min(3).max(160),
      body: z.string().trim().min(5).max(1000),
      category: z.enum(["client", "court", "counterparty"]).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("seed_mailpit"),
    })
    .strict(),
]);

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
    return problemResponse(403, "Доступ запрещён", "Управление имитацией сбоев стенда доступно только ADMIN.", { traceId });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return problemResponse(400, "Некорректный JSON", "Ошибка разбора тела.", { traceId });
  }

  const parsed = OutageActionSchema.safeParse(body);
  if (!parsed.success) {
    return problemResponse(422, "Ошибка валидации", parsed.error.issues.map((i) => i.message).join("; "), { traceId });
  }

  if (parsed.data.action === "toggle") {
    const value = await setOutageSimulated(parsed.data.target, parsed.data.enabled);
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: parsed.data.enabled ? "integration.degraded_enabled" : "integration.degraded_recovered",
      outcome: "ALLOWED",
      resourceType: "Adapter",
      resourceId: parsed.data.target,
      route: ROUTE,
      detail: `${parsed.data.target} переключён в состояние ${value ? "OUTAGE (деградация)" : "NORMAL (штатно)"}.`,
    });
    recordHttpRequest(ROUTE, "POST", 200, (performance.now() - started) / 1000);
    return NextResponse.json({ target: parsed.data.target, enabled: value }, { status: 200, headers: { "X-Request-ID": traceId } });
  }

  if (parsed.data.action === "seed_mailpit") {
    try {
      const result = await seedMailpitFromApp();
      recordHttpRequest(ROUTE, "POST", 200, (performance.now() - started) / 1000);
      return NextResponse.json(result, { status: 200, headers: { "X-Request-ID": traceId } });
    } catch (err) {
      return problemResponse(503, "Mailpit недоступен", err instanceof Error ? err.message : "Ошибка SMTP/HTTP Mailpit", { traceId });
    }
  }

  try {
    const sent = await sendLiveDemoEmail({
      subject: parsed.data.subject,
      body: parsed.data.body,
      category: parsed.data.category,
    });
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "integration.test_mail_sent",
      outcome: "ALLOWED",
      resourceType: "Mailpit",
      resourceId: sent.messageId,
      route: ROUTE,
      detail: `Отправлено учебное входящее письмо «${parsed.data.subject}» через SMTP.`,
    });
    recordHttpRequest(ROUTE, "POST", 201, (performance.now() - started) / 1000);
    return NextResponse.json(sent, { status: 201, headers: { "X-Request-ID": traceId } });
  } catch (err) {
    return problemResponse(503, "Ошибка отправки в Mailpit", err instanceof Error ? err.message : "SMTP недоступен", { traceId });
  }
}
