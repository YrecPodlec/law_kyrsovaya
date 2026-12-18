import "server-only";
import { getDb } from "./db";
import { logEvent } from "./observability/logger";
import type { AuditOutcome } from "./generated/prisma/client";

export interface AuditInput {
  traceId: string;
  actorId?: string | null;
  actorSub?: string | null;
  actorRole?: string | null;
  event: string;
  outcome: AuditOutcome;
  resourceType?: string;
  resourceId?: string;
  route?: string;
  detail?: string;
}

export async function recordAudit(input: AuditInput): Promise<void> {
  const level = input.outcome === "ERROR" ? "ERROR" : input.outcome === "DENIED" ? "WARN" : "INFO";
  logEvent(level, input.event, input.detail ?? input.event, {
    trace_id: input.traceId,
    user_sub: input.actorSub ?? "anonymous",
    role: input.actorRole ?? "none",
    outcome: input.outcome,
    resource_type: input.resourceType,
    resource_id: input.resourceId,
    route: input.route,
  });

  try {
    await getDb().auditLog.create({
      data: {
        traceId: input.traceId,
        actorId: input.actorId ?? null,
        actorSub: input.actorSub ?? null,
        actorRole: input.actorRole ?? null,
        event: input.event,
        outcome: input.outcome,
        resourceType: input.resourceType ?? null,
        resourceId: input.resourceId ?? null,
        route: input.route ?? null,
        detail: input.detail ?? null,
      },
    });
  } catch (err) {
    logEvent("ERROR", "db.audit_write_failed", "Failed to persist audit record", {
      trace_id: input.traceId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
