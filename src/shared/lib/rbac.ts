export type AppUserRole = "LAWYER" | "ASSISTANT" | "ADMIN";
export type AppMemberAccess = "OWNER" | "EDITOR" | "VIEWER";

export interface AuthActor {
  id: string;
  oidcSub: string;
  name: string;
  email: string;
  role: AppUserRole;
  adGroup: string;
  isActive: boolean;
}

export interface CaseAccessTarget {
  id: string;
  lawyerId: string;
  deletedAt: Date | null;
  members: Array<{ lawyerId: string; access: AppMemberAccess }>;
}

export function mapAdGroupToRole(groups: string[]): AppUserRole | null {
  if (groups.includes("PRAVO_ADMINS")) return "ADMIN";
  if (groups.includes("PRAVO_LAWYERS")) return "LAWYER";
  if (groups.includes("PRAVO_ASSISTANTS")) return "ASSISTANT";
  return null;
}

export function adGroupForRole(role: AppUserRole): string {
  if (role === "ADMIN") return "PRAVO_ADMINS";
  if (role === "LAWYER") return "PRAVO_LAWYERS";
  return "PRAVO_ASSISTANTS";
}

export function roleLabelRu(role: AppUserRole): string {
  if (role === "ADMIN") return "Администратор";
  if (role === "LAWYER") return "Юрист";
  return "Помощник";
}

export function getMemberAccess(actor: AuthActor, target: CaseAccessTarget): AppMemberAccess | null {
  if (!actor.isActive || target.deletedAt) return null;
  if (target.lawyerId === actor.id) return "OWNER";
  const membership = target.members.find((m) => m.lawyerId === actor.id);
  return membership ? membership.access : null;
}

/**
 * Per Report 3 Table 3.1 & 3.2:
 * - LAWYER and ASSISTANT can read ONLY cases they are explicitly assigned to (BOLA protection).
 * - ADMIN manages roles/settings; reading case contents requires explicit case assignment too!
 */
export function canReadCase(actor: AuthActor, target: CaseAccessTarget): boolean {
  return getMemberAccess(actor, target) !== null;
}

/**
 * Editing status, deadlines, or linking materials requires OWNER or EDITOR membership
 * AND role != ASSISTANT (assistants are read-only per Report 3 Table 3.2).
 */
export function canEditCase(actor: AuthActor, target: CaseAccessTarget): boolean {
  if (!actor.isActive || target.deletedAt) return false;
  if (actor.role === "ASSISTANT") return false;
  const access = getMemberAccess(actor, target);
  return access === "OWNER" || access === "EDITOR";
}

export function canDeleteCase(actor: AuthActor, target: CaseAccessTarget): boolean {
  if (!actor.isActive || target.deletedAt) return false;
  if (actor.role === "ASSISTANT") return false;
  return getMemberAccess(actor, target) === "OWNER";
}

export function canCreateCase(actor: AuthActor): boolean {
  return actor.isActive && actor.role === "LAWYER";
}

export function canManageAdmin(actor: AuthActor): boolean {
  return actor.isActive && actor.role === "ADMIN";
}
