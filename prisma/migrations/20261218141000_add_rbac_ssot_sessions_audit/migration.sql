-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('LAWYER', 'ASSISTANT', 'ADMIN');
CREATE TYPE "CaseMemberAccess" AS ENUM ('OWNER', 'EDITOR', 'VIEWER');
CREATE TYPE "AuditOutcome" AS ENUM ('ALLOWED', 'DENIED', 'ERROR');

-- AlterTable Client
ALTER TABLE "Client" ADD COLUMN "inn" TEXT;

-- AlterTable Lawyer (safe expand & backfill for existing seeded rows)
ALTER TABLE "Lawyer"
  ADD COLUMN "oidcSub" TEXT,
  ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'LAWYER',
  ADD COLUMN "adGroup" TEXT NOT NULL DEFAULT 'PRAVO_LAWYERS',
  ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

UPDATE "Lawyer" SET "oidcSub" = 'emp-' || "id" WHERE "oidcSub" IS NULL;
ALTER TABLE "Lawyer" ALTER COLUMN "oidcSub" SET NOT NULL;

CREATE UNIQUE INDEX "Lawyer_oidcSub_key" ON "Lawyer"("oidcSub");
CREATE INDEX "Lawyer_role_isActive_idx" ON "Lawyer"("role", "isActive");

-- AlterTable LegalCase
ALTER TABLE "LegalCase" ADD COLUMN "deletedAt" TIMESTAMP(3);
CREATE INDEX "LegalCase_deletedAt_idx" ON "LegalCase"("deletedAt");

-- AlterTable Document (SSOT binding with versioning per Expand/Contract)
DROP INDEX IF EXISTS "Document_driveFileId_key";
ALTER TABLE "Document"
  DROP COLUMN IF EXISTS "driveFileId",
  ADD COLUMN "folderId" TEXT NOT NULL DEFAULT 'contracts',
  ADD COLUMN "format" TEXT NOT NULL DEFAULT 'PDF',
  ADD COLUMN "sizeLabel" TEXT NOT NULL DEFAULT '—',
  ADD COLUMN "sourceKey" TEXT NOT NULL DEFAULT 'archive-fs',
  ADD COLUMN "externalId" TEXT,
  ADD COLUMN "documentVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "updatedAtSource" DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN "linkedById" TEXT;

UPDATE "Document" SET "externalId" = 'LEGACY-' || "id" WHERE "externalId" IS NULL;
ALTER TABLE "Document" ALTER COLUMN "externalId" SET NOT NULL;
ALTER TABLE "Document" ALTER COLUMN "updatedAtSource" DROP DEFAULT;

CREATE UNIQUE INDEX "Document_caseId_sourceKey_externalId_key" ON "Document"("caseId", "sourceKey", "externalId");

-- AlterTable Email (SSOT binding for corporate mail / Mailpit / IMAP)
DROP INDEX IF EXISTS "Email_gmailMessageId_key";
DROP INDEX IF EXISTS "Email_gmailThreadId_idx";
ALTER TABLE "Email"
  DROP COLUMN IF EXISTS "gmailMessageId",
  DROP COLUMN IF EXISTS "gmailThreadId",
  ADD COLUMN "category" TEXT NOT NULL DEFAULT 'client',
  ADD COLUMN "sourceKey" TEXT NOT NULL DEFAULT 'mailpit',
  ADD COLUMN "externalMessageId" TEXT,
  ADD COLUMN "externalThreadId" TEXT,
  ADD COLUMN "participants" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "linkedById" TEXT;

UPDATE "Email" SET "externalMessageId" = '<legacy-' || "id" || '@pravo.local>' WHERE "externalMessageId" IS NULL;
UPDATE "Email" SET "externalThreadId" = 'thread-' || "id" WHERE "externalThreadId" IS NULL;
ALTER TABLE "Email" ALTER COLUMN "externalMessageId" SET NOT NULL;
ALTER TABLE "Email" ALTER COLUMN "externalThreadId" SET NOT NULL;
ALTER TABLE "Email" ALTER COLUMN "participants" DROP DEFAULT;

CREATE INDEX "Email_externalThreadId_idx" ON "Email"("externalThreadId");
CREATE UNIQUE INDEX "Email_caseId_sourceKey_externalMessageId_key" ON "Email"("caseId", "sourceKey", "externalMessageId");

-- CreateTable CaseMember
CREATE TABLE "CaseMember" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "lawyerId" TEXT NOT NULL,
    "access" "CaseMemberAccess" NOT NULL DEFAULT 'VIEWER',
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaseMember_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CaseMember_lawyerId_idx" ON "CaseMember"("lawyerId");
CREATE UNIQUE INDEX "CaseMember_caseId_lawyerId_key" ON "CaseMember"("caseId", "lawyerId");

-- CreateTable Session
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "lawyerId" TEXT NOT NULL,
    "oidcNonce" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");
CREATE INDEX "Session_lawyerId_revokedAt_idx" ON "Session"("lawyerId", "revokedAt");
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateTable OidcAuthAttempt
CREATE TABLE "OidcAuthAttempt" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "codeVerifier" TEXT NOT NULL,
    "returnTo" TEXT NOT NULL DEFAULT '/cases',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OidcAuthAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OidcAuthAttempt_state_key" ON "OidcAuthAttempt"("state");
CREATE INDEX "OidcAuthAttempt_expiresAt_idx" ON "OidcAuthAttempt"("expiresAt");

-- CreateTable AuditLog
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "traceId" TEXT NOT NULL,
    "actorId" TEXT,
    "actorSub" TEXT,
    "actorRole" TEXT,
    "event" TEXT NOT NULL,
    "outcome" "AuditOutcome" NOT NULL,
    "resourceType" TEXT,
    "resourceId" TEXT,
    "route" TEXT,
    "detail" TEXT,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AuditLog_ts_idx" ON "AuditLog"("ts");
CREATE INDEX "AuditLog_event_idx" ON "AuditLog"("event");
CREATE INDEX "AuditLog_actorSub_idx" ON "AuditLog"("actorSub");

-- CreateTable SystemSetting
CREATE TABLE "SystemSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("key")
);

-- AddForeignKeys
ALTER TABLE "CaseMember" ADD CONSTRAINT "CaseMember_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CaseMember" ADD CONSTRAINT "CaseMember_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "Lawyer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Session" ADD CONSTRAINT "Session_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "Lawyer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "Lawyer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
