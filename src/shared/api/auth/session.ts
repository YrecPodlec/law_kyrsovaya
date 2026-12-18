import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getDb } from "../db";
import { verifyRs256Jwt } from "./oidc";
import type { AuthActor } from "../../lib/rbac";

export const SESSION_COOKIE_NAME = "pravo_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours working shift

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export async function createServerSession(lawyerId: string, oidcNonce?: string): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await getDb().session.create({
    data: {
      tokenHash,
      lawyerId,
      oidcNonce: oidcNonce ?? null,
      expiresAt,
    },
  });

  return { rawToken, expiresAt };
}

export function sessionCookieOptions(expiresAt: Date) {
  const isSecure =
    process.env.COOKIE_SECURE === "true" ||
    (process.env.COOKIE_SECURE !== "false" && process.env.VERCEL === "1");
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isSecure,
    path: "/",
    expires: expiresAt,
  };
}

export async function resolveActorFromSessionToken(rawToken: string | undefined): Promise<AuthActor | null> {
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken);
  const session = await getDb().session.findUnique({
    where: { tokenHash },
    include: { lawyer: true },
  });

  if (!session) return null;
  if (session.revokedAt !== null) return null;
  if (session.expiresAt.getTime() <= Date.now()) return null;
  if (!session.lawyer.isActive) return null;

  return {
    id: session.lawyer.id,
    oidcSub: session.lawyer.oidcSub,
    name: session.lawyer.name,
    email: session.lawyer.email,
    role: session.lawyer.role,
    adGroup: session.lawyer.adGroup,
    isActive: session.lawyer.isActive,
  };
}

export async function getCurrentActor(): Promise<AuthActor | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return resolveActorFromSessionToken(rawToken);
}

/**
 * Authenticates an API request via either:
 * 1) BFF server-side HttpOnly session cookie (browser)
 * 2) OAuth 2.0 Bearer access token (service/API clients per OpenAPI spec; rejects ID tokens!)
 */
export async function authenticateApiRequest(request: Request): Promise<AuthActor | null> {
  const authHeader = request.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    try {
      const claims = await verifyRs256Jwt(token, { tokenUse: "access" });
      const lawyer = await getDb().lawyer.findUnique({ where: { oidcSub: claims.sub } });
      if (!lawyer || !lawyer.isActive) return null;
      return {
        id: lawyer.id,
        oidcSub: lawyer.oidcSub,
        name: lawyer.name,
        email: lawyer.email,
        role: lawyer.role,
        adGroup: lawyer.adGroup,
        isActive: lawyer.isActive,
      };
    } catch {
      return null;
    }
  }

  // Fallback to BFF session cookie
  const cookieHeader = request.headers.get("cookie") ?? "";
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`));
  const rawToken = match ? decodeURIComponent(match[1]) : undefined;
  return resolveActorFromSessionToken(rawToken);
}

export async function revokeCurrentSession(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  await getDb().session.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllUserSessions(lawyerId: string): Promise<number> {
  const res = await getDb().session.updateMany({
    where: { lawyerId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return res.count;
}
