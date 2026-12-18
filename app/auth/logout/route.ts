import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiRequest, revokeCurrentSession, SESSION_COOKIE_NAME, sessionCookieOptions } from "@/shared/api/auth/session";
import { extractTraceId } from "@/shared/api/observability/trace";
import { recordAudit } from "@/shared/api/audit";

async function handleLogout(request: NextRequest, asRedirect: boolean) {
  const traceId = extractTraceId(request.headers);
  const actor = await authenticateApiRequest(request);
  const rawToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;

  await revokeCurrentSession(rawToken);

  if (actor) {
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "auth.session_revoked",
      outcome: "ALLOWED",
      resourceType: "Session",
      resourceId: actor.oidcSub,
      route: "/auth/logout",
      detail: "Пользователь завершил сеанс работы в системе «ПРАВО».",
    });
  }

  const origin = process.env.APP_PUBLIC_URL || request.nextUrl.origin;
  const response = asRedirect
    ? NextResponse.redirect(new URL("/login", origin))
    : NextResponse.json({ status: "logged_out" }, { status: 200 });

  response.cookies.set(SESSION_COOKIE_NAME, "", {
    ...sessionCookieOptions(new Date(0)),
    maxAge: 0,
  });
  response.headers.set("X-Request-ID", traceId);
  return response;
}

export async function POST(request: NextRequest) {
  const accept = request.headers.get("accept") ?? "";
  return handleLogout(request, accept.includes("text/html"));
}

export async function GET(request: NextRequest) {
  return handleLogout(request, true);
}
