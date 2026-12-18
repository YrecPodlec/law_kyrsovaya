import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/shared/api/db";
import { generatePkcePair, OIDC_CLIENT_ID } from "@/shared/api/auth/oidc";
import { extractTraceId } from "@/shared/api/observability/trace";
import { logEvent } from "@/shared/api/observability/logger";

export async function GET(request: NextRequest) {
  const traceId = extractTraceId(request.headers);
  const sub = request.nextUrl.searchParams.get("sub")?.trim() || "emp-smirnova";
  const rawReturnTo = request.nextUrl.searchParams.get("returnTo") || "/cases";
  // Prevent open redirect: only relative paths starting with single '/'
  const returnTo = rawReturnTo.startsWith("/") && !rawReturnTo.startsWith("//") ? rawReturnTo : "/cases";

  const state = crypto.randomBytes(18).toString("base64url");
  const nonce = crypto.randomBytes(18).toString("base64url");
  const { codeVerifier, codeChallenge } = generatePkcePair();

  await getDb().oidcAuthAttempt.create({
    data: {
      state,
      nonce,
      codeVerifier,
      returnTo,
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    },
  });

  const origin = process.env.APP_PUBLIC_URL || request.nextUrl.origin;
  const redirectUri = `${origin}/auth/callback`;
  const authorizeUrl = new URL("/api/idp/authorize", origin);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", OIDC_CLIENT_ID);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("scope", "openid profile email groups");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("nonce", nonce);
  authorizeUrl.searchParams.set("code_challenge", codeChallenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  authorizeUrl.searchParams.set("login_hint", sub);

  logEvent("INFO", "auth.oidc_login_started", "Redirecting employee to corporate IdP (OIDC + PKCE)", {
    trace_id: traceId,
    login_hint: sub,
  });

  const response = NextResponse.redirect(authorizeUrl);
  response.headers.set("X-Request-ID", traceId);
  return response;
}
