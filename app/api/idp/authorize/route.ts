import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/shared/api/db";
import { issueAuthorizationCode, OIDC_CLIENT_ID } from "@/shared/api/auth/oidc";
import { extractTraceId } from "@/shared/api/observability/trace";
import { recordAudit } from "@/shared/api/audit";
import { getMetrics } from "@/shared/api/observability/metrics";

/**
 * Simulated corporate Identity Provider (Keycloak + AD/LDAP bridge) for local & Docker demo.
 * Validates client_id, redirect_uri, active AD status, and issues a single-use PKCE authorization code.
 */
export async function GET(request: NextRequest) {
  const traceId = extractTraceId(request.headers);
  const sp = request.nextUrl.searchParams;
  const clientId = sp.get("client_id");
  const redirectUri = sp.get("redirect_uri");
  const state = sp.get("state");
  const nonce = sp.get("nonce");
  const codeChallenge = sp.get("code_challenge");
  const loginHint = sp.get("login_hint") ?? "emp-smirnova";

  const origin = process.env.APP_PUBLIC_URL || request.nextUrl.origin;
  const expectedRedirect = `${origin}/auth/callback`;

  if (clientId !== OIDC_CLIENT_ID || redirectUri !== expectedRedirect || !state || !nonce || !codeChallenge) {
    return NextResponse.json(
      { error: "invalid_request", error_description: "Некорректные параметры OIDC-запроса или redirect_uri_mismatch." },
      { status: 400, headers: { "X-Request-ID": traceId } },
    );
  }

  const employee = await getDb().lawyer.findUnique({ where: { oidcSub: loginHint } });
  if (!employee || !employee.isActive) {
    getMetrics().authAccessDeniedTotal.inc({ route: "/api/idp/authorize", reason: "user_disabled" });
    await recordAudit({
      traceId,
      actorSub: loginHint,
      event: "auth.oidc_login_failed",
      outcome: "DENIED",
      resourceType: "IdP",
      resourceId: loginHint,
      route: "/api/idp/authorize",
      detail: employee ? "Учётная запись сотрудника заблокирована в корпоративном каталоге (оффбординг)." : "Сотрудник не найден в каталоге AD.",
    });
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("error", employee ? "account_disabled" : "unknown_user");
    return NextResponse.redirect(loginUrl);
  }

  const code = await issueAuthorizationCode({
    sub: employee.oidcSub,
    email: employee.email,
    name: employee.name,
    groups: [employee.adGroup],
    nonce,
    codeChallenge,
    redirectUri,
  });

  const callbackUrl = new URL(redirectUri);
  callbackUrl.searchParams.set("code", code);
  callbackUrl.searchParams.set("state", state);

  const response = NextResponse.redirect(callbackUrl);
  response.headers.set("X-Request-ID", traceId);
  return response;
}
