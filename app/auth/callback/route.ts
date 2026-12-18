import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/shared/api/db";
import { exchangeAuthorizationCode, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, verifyRs256Jwt } from "@/shared/api/auth/oidc";
import { createServerSession, SESSION_COOKIE_NAME, sessionCookieOptions } from "@/shared/api/auth/session";
import { adGroupForRole, mapAdGroupToRole } from "@/shared/lib/rbac";
import { extractTraceId } from "@/shared/api/observability/trace";
import { recordAudit } from "@/shared/api/audit";
import { getMetrics, recordHttpRequest } from "@/shared/api/observability/metrics";
import { problemResponse } from "@/shared/api/problem";

export async function GET(request: NextRequest) {
  const started = performance.now();
  const traceId = extractTraceId(request.headers);
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");

  if (!code || !state) {
    getMetrics().authAccessDeniedTotal.inc({ route: "/auth/callback", reason: "missing_state_or_code" });
    recordHttpRequest("/auth/callback", "GET", 400, (performance.now() - started) / 1000);
    return problemResponse(400, "Некорректный callback", "Отсутствуют обязательные параметры code или state.", { traceId });
  }

  const db = getDb();
  const attempt = await db.oidcAuthAttempt.findUnique({ where: { state } });
  if (!attempt || attempt.expiresAt.getTime() < Date.now()) {
    if (attempt) {
      await db.oidcAuthAttempt.delete({ where: { id: attempt.id } }).catch(() => {});
    }
    getMetrics().authAccessDeniedTotal.inc({ route: "/auth/callback", reason: "state_mismatch" });
    await recordAudit({
      traceId,
      event: "auth.oidc_login_failed",
      outcome: "DENIED",
      route: "/auth/callback",
      detail: "Параметр state не найден или истёк (защита от CSRF на callback).",
    });
    recordHttpRequest("/auth/callback", "GET", 400, (performance.now() - started) / 1000);
    return problemResponse(400, "Ошибка проверки state", "Попытка входа не найдена или устарела. Повторите вход.", { traceId });
  }

  // Delete attempt immediately so state cannot be replayed
  await db.oidcAuthAttempt.delete({ where: { id: attempt.id } });

  const origin = process.env.APP_PUBLIC_URL || request.nextUrl.origin;
  const redirectUri = `${origin}/auth/callback`;

  try {
    const tokens = await exchangeAuthorizationCode({
      code,
      codeVerifier: attempt.codeVerifier,
      clientId: OIDC_CLIENT_ID,
      clientSecret: OIDC_CLIENT_SECRET,
      redirectUri,
    });

    const claims = await verifyRs256Jwt(tokens.id_token, {
      nonce: attempt.nonce,
      tokenUse: "id",
    });

    const mappedRole = mapAdGroupToRole(claims.groups ?? []);
    if (!mappedRole) {
      getMetrics().authAccessDeniedTotal.inc({ route: "/auth/callback", reason: "no_ad_group" });
      await recordAudit({
        traceId,
        actorSub: claims.sub,
        event: "auth.oidc_login_failed",
        outcome: "DENIED",
        route: "/auth/callback",
        detail: "Учётная запись не входит в разрешённые группы AD (PRAVO_*).",
      });
      recordHttpRequest("/auth/callback", "GET", 403, (performance.now() - started) / 1000);
      return problemResponse(403, "Доступ запрещён", "Нет разрешённой корпоративной группы доступа.", { traceId });
    }

    const lawyer = await db.lawyer.upsert({
      where: { oidcSub: claims.sub },
      update: {
        name: claims.name ?? claims.sub,
        role: mappedRole,
        adGroup: adGroupForRole(mappedRole),
      },
      create: {
        oidcSub: claims.sub,
        email: claims.email ?? `${claims.sub}@pravo.local`,
        name: claims.name ?? claims.sub,
        role: mappedRole,
        adGroup: adGroupForRole(mappedRole),
        isActive: true,
      },
    });

    if (!lawyer.isActive) {
      getMetrics().authAccessDeniedTotal.inc({ route: "/auth/callback", reason: "account_disabled" });
      recordHttpRequest("/auth/callback", "GET", 403, (performance.now() - started) / 1000);
      return problemResponse(403, "Учётная запись отключена", "Доступ к системе «ПРАВО» прекращён.", { traceId });
    }

    const session = await createServerSession(lawyer.id, attempt.nonce);

    await recordAudit({
      traceId,
      actorId: lawyer.id,
      actorSub: lawyer.oidcSub,
      actorRole: lawyer.role,
      event: "auth.oidc_login_success",
      outcome: "ALLOWED",
      resourceType: "Session",
      resourceId: lawyer.oidcSub,
      route: "/auth/callback",
      detail: `Выполнен корпоративный вход OIDC + PKCE (группа ${lawyer.adGroup}).`,
    });

    recordHttpRequest("/auth/callback", "GET", 302, (performance.now() - started) / 1000);
    const targetUrl = new URL(lawyer.role === "ADMIN" && attempt.returnTo === "/cases" ? "/admin" : attempt.returnTo, origin);
    const response = NextResponse.redirect(targetUrl);
    response.cookies.set(SESSION_COOKIE_NAME, session.rawToken, sessionCookieOptions(session.expiresAt));
    response.headers.set("X-Request-ID", traceId);
    return response;
  } catch (error) {
    getMetrics().authAccessDeniedTotal.inc({ route: "/auth/callback", reason: "token_verification_failed" });
    await recordAudit({
      traceId,
      event: "auth.oidc_login_failed",
      outcome: "DENIED",
      route: "/auth/callback",
      detail: error instanceof Error ? error.message : "Ошибка обмена authorization code.",
    });
    recordHttpRequest("/auth/callback", "GET", 400, (performance.now() - started) / 1000);
    return problemResponse(400, "Ошибка аутентификации OIDC", "Не удалось подтвердить токен провайдера.", { traceId });
  }
}
