import "server-only";
import crypto from "node:crypto";
import { getDb } from "../db";

export const OIDC_ISSUER = process.env.OIDC_ISSUER ?? "https://idp.pravo.local/realms/pravo";
export const OIDC_CLIENT_ID = process.env.OIDC_CLIENT_ID ?? "pravo-web-crm";
export const OIDC_CLIENT_SECRET = process.env.OIDC_CLIENT_SECRET ?? "dev-oidc-client-secret-pravo-local";

const KEY_SETTING_NAME = "oidc_rs256_jwk_private";
const CODE_PREFIX = "oidc_code:";
const IDP_KID = "pravo-idp-rs256-key-1";

interface IdpKeyPair {
  kid: string;
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  publicJwk: Record<string, unknown>;
}

interface StoredAuthCode {
  sub: string;
  email: string;
  name: string;
  groups: string[];
  nonce: string;
  codeChallenge: string;
  redirectUri: string;
  expiresAt: number;
}

const globalForIdp = globalThis as unknown as {
  pravoIdpKeys?: IdpKeyPair;
  pravoFallbackCodes?: Map<string, StoredAuthCode>;
};

function getFallbackCodes(): Map<string, StoredAuthCode> {
  if (!globalForIdp.pravoFallbackCodes) {
    globalForIdp.pravoFallbackCodes = new Map();
  }
  return globalForIdp.pravoFallbackCodes;
}

function buildKeyPairFromPrivateJwk(privateJwk: crypto.JsonWebKey): IdpKeyPair {
  const privateKey = crypto.createPrivateKey({ key: privateJwk, format: "jwk" });
  const publicKey = crypto.createPublicKey(privateKey);
  const exportedPub = publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  return {
    kid: IDP_KID,
    privateKey,
    publicKey,
    publicJwk: { ...exportedPub, kid: IDP_KID, alg: "RS256", use: "sig" },
  };
}

/**
 * Loads or generates the IdP RS256 signing keypair persisted in PostgreSQL (SystemSetting),
 * ensuring all Vercel serverless instances and Kubernetes replicas share identical keys & JWKS.
 */
async function getIdpKeyPair(): Promise<IdpKeyPair> {
  if (globalForIdp.pravoIdpKeys) {
    return globalForIdp.pravoIdpKeys;
  }

  try {
    const db = getDb();
    const existing = await db.systemSetting.findUnique({ where: { key: KEY_SETTING_NAME } });
    if (existing?.value) {
      const parsed = JSON.parse(existing.value) as crypto.JsonWebKey;
      globalForIdp.pravoIdpKeys = buildKeyPairFromPrivateJwk(parsed);
      return globalForIdp.pravoIdpKeys;
    }

    const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const privateJwk = privateKey.export({ format: "jwk" }) as crypto.JsonWebKey;
    try {
      await db.systemSetting.create({
        data: { key: KEY_SETTING_NAME, value: JSON.stringify(privateJwk) },
      });
      globalForIdp.pravoIdpKeys = buildKeyPairFromPrivateJwk(privateJwk);
      return globalForIdp.pravoIdpKeys;
    } catch {
      // Handle race condition when two cold starts generate simultaneously
      const raced = await db.systemSetting.findUnique({ where: { key: KEY_SETTING_NAME } });
      if (raced?.value) {
        globalForIdp.pravoIdpKeys = buildKeyPairFromPrivateJwk(JSON.parse(raced.value) as crypto.JsonWebKey);
        return globalForIdp.pravoIdpKeys;
      }
      globalForIdp.pravoIdpKeys = buildKeyPairFromPrivateJwk(privateJwk);
      return globalForIdp.pravoIdpKeys;
    }
  } catch {
    const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const privateJwk = privateKey.export({ format: "jwk" }) as crypto.JsonWebKey;
    globalForIdp.pravoIdpKeys = buildKeyPairFromPrivateJwk(privateJwk);
    return globalForIdp.pravoIdpKeys;
  }
}

export async function getJwksDocument(): Promise<{ keys: Array<Record<string, unknown>> }> {
  const keys = await getIdpKeyPair();
  return { keys: [keys.publicJwk] };
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function verifyPkce(codeVerifier: string, expectedChallenge: string): boolean {
  const actual = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  return crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expectedChallenge));
}

function hashCode(code: string): string {
  return crypto.createHash("sha256").update(code).digest("hex");
}

/**
 * Issues a single-use authorization code stored in PostgreSQL (shared across serverless instances).
 */
export async function issueAuthorizationCode(params: {
  sub: string;
  email: string;
  name: string;
  groups: string[];
  nonce: string;
  codeChallenge: string;
  redirectUri: string;
}): Promise<string> {
  const code = crypto.randomBytes(24).toString("base64url");
  const record: StoredAuthCode = {
    ...params,
    expiresAt: Date.now() + 120_000, // 2 minutes single-use code
  };
  const key = `${CODE_PREFIX}${hashCode(code)}`;

  try {
    await getDb().systemSetting.upsert({
      where: { key },
      update: { value: JSON.stringify(record) },
      create: { key, value: JSON.stringify(record) },
    });
  } catch {
    getFallbackCodes().set(code, record);
  }
  return code;
}

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export async function signRs256Jwt(payload: Record<string, unknown>, ttlSeconds = 900): Promise<string> {
  const keys = await getIdpKeyPair();
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = {
    iss: OIDC_ISSUER,
    aud: OIDC_CLIENT_ID,
    iat: now,
    nbf: now,
    exp: now + ttlSeconds,
    ...payload,
  };
  const header = { alg: "RS256", typ: "JWT", kid: keys.kid };
  const signingInput = `${base64UrlJson(header)}.${base64UrlJson(fullPayload)}`;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(signingInput), keys.privateKey).toString("base64url");
  return `${signingInput}.${signature}`;
}

export interface VerifiedJwtClaims {
  iss: string;
  sub: string;
  aud: string;
  iat: number;
  nbf: number;
  exp: number;
  nonce?: string;
  email?: string;
  name?: string;
  groups?: string[];
  token_use?: string;
}

export async function verifyRs256Jwt(
  token: string,
  expected: { audience?: string; issuer?: string; nonce?: string; tokenUse?: string } = {},
): Promise<VerifiedJwtClaims> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed JWT structure");
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8")) as { alg?: string };
  if (header.alg !== "RS256") throw new Error("Unexpected JWT algorithm");

  const keys = await getIdpKeyPair();
  const validSig = crypto.verify(
    "RSA-SHA256",
    Buffer.from(`${headerB64}.${payloadB64}`),
    keys.publicKey,
    Buffer.from(sigB64, "base64url"),
  );
  if (!validSig) throw new Error("Invalid JWT signature");

  const claims = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as VerifiedJwtClaims;
  const now = Math.floor(Date.now() / 1000);

  if (claims.iss !== (expected.issuer ?? OIDC_ISSUER)) throw new Error("JWT issuer mismatch");
  if (claims.aud !== (expected.audience ?? OIDC_CLIENT_ID)) throw new Error("JWT audience mismatch");
  if (typeof claims.exp !== "number" || claims.exp <= now) throw new Error("JWT expired");
  if (typeof claims.nbf === "number" && claims.nbf > now + 5) throw new Error("JWT not yet valid");
  if (expected.nonce && claims.nonce !== expected.nonce) throw new Error("OIDC nonce mismatch");
  if (expected.tokenUse && claims.token_use !== expected.tokenUse) throw new Error("Wrong token_use claim");

  return claims;
}

export async function exchangeAuthorizationCode(params: {
  code: string;
  codeVerifier: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}): Promise<{ id_token: string; access_token: string; token_type: "Bearer"; expires_in: number }> {
  if (params.clientId !== OIDC_CLIENT_ID || params.clientSecret !== OIDC_CLIENT_SECRET) {
    throw new Error("invalid_client");
  }

  let record: StoredAuthCode | undefined;
  const key = `${CODE_PREFIX}${hashCode(params.code)}`;
  try {
    const db = getDb();
    const row = await db.systemSetting.findUnique({ where: { key } });
    if (row) {
      // Single-use code: delete immediately so it can never be replayed
      await db.systemSetting.delete({ where: { key } }).catch(() => {});
      record = JSON.parse(row.value) as StoredAuthCode;
    }
  } catch {
    record = getFallbackCodes().get(params.code);
    getFallbackCodes().delete(params.code);
  }

  if (!record || record.expiresAt < Date.now()) {
    throw new Error("invalid_grant");
  }
  if (record.redirectUri !== params.redirectUri) {
    throw new Error("redirect_uri_mismatch");
  }
  if (!verifyPkce(params.codeVerifier, record.codeChallenge)) {
    throw new Error("invalid_pkce_verifier");
  }

  const [idToken, accessToken] = await Promise.all([
    signRs256Jwt(
      {
        sub: record.sub,
        email: record.email,
        name: record.name,
        groups: record.groups,
        nonce: record.nonce,
        token_use: "id",
      },
      900,
    ),
    signRs256Jwt(
      {
        sub: record.sub,
        groups: record.groups,
        token_use: "access",
      },
      900,
    ),
  ]);

  return { id_token: idToken, access_token: accessToken, token_type: "Bearer", expires_in: 900 };
}
