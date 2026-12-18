import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canCreateCase,
  canDeleteCase,
  canEditCase,
  canManageAdmin,
  canReadCase,
  mapAdGroupToRole,
  type AuthActor,
  type CaseAccessTarget,
} from "../src/shared/lib/rbac";
import { CreateCaseSchema, PatchCaseSchema, isUuid } from "../src/shared/lib/validation";

const smirnova: AuthActor = {
  id: "u-smirnova",
  oidcSub: "emp-smirnova",
  name: "Анна Смирнова",
  email: "anna@example.test",
  role: "LAWYER",
  adGroup: "PRAVO_LAWYERS",
  isActive: true,
};

const orlov: AuthActor = {
  id: "u-orlov",
  oidcSub: "emp-orlov",
  name: "Дмитрий Орлов",
  email: "orlov@example.test",
  role: "LAWYER",
  adGroup: "PRAVO_LAWYERS",
  isActive: true,
};

const assistant: AuthActor = {
  id: "u-morozova",
  oidcSub: "emp-morozova",
  name: "Елена Морозова",
  email: "morozova@example.test",
  role: "ASSISTANT",
  adGroup: "PRAVO_ASSISTANTS",
  isActive: true,
};

const admin: AuthActor = {
  id: "u-volkov",
  oidcSub: "emp-volkov",
  name: "Игорь Волков",
  email: "admin@example.test",
  role: "ADMIN",
  adGroup: "PRAVO_ADMINS",
  isActive: true,
};

const case1: CaseAccessTarget = {
  id: "09db68ed-8455-4a2a-a8ef-a2f367b0d111",
  lawyerId: smirnova.id,
  deletedAt: null,
  members: [
    { lawyerId: smirnova.id, access: "OWNER" },
    { lawyerId: assistant.id, access: "VIEWER" },
  ],
};

test("maps Active Directory groups strictly and denies unknown groups", () => {
  assert.equal(mapAdGroupToRole(["PRAVO_LAWYERS"]), "LAWYER");
  assert.equal(mapAdGroupToRole(["PRAVO_ASSISTANTS"]), "ASSISTANT");
  assert.equal(mapAdGroupToRole(["PRAVO_ADMINS"]), "ADMIN");
  assert.equal(mapAdGroupToRole(["OTHER_DEPT"]), null);
  assert.equal(mapAdGroupToRole([]), null);
});

test("enforces object-level authorization (BOLA) and least privilege", () => {
  // Owner lawyer has full read/edit/delete access
  assert.equal(canReadCase(smirnova, case1), true);
  assert.equal(canEditCase(smirnova, case1), true);
  assert.equal(canDeleteCase(smirnova, case1), true);
  assert.equal(canCreateCase(smirnova), true);

  // Another lawyer cannot read or edit foreign case (BOLA blocked)
  assert.equal(canReadCase(orlov, case1), false);
  assert.equal(canEditCase(orlov, case1), false);
  assert.equal(canDeleteCase(orlov, case1), false);

  // Assigned assistant can read, but cannot edit, delete, or create cases
  assert.equal(canReadCase(assistant, case1), true);
  assert.equal(canEditCase(assistant, case1), false);
  assert.equal(canDeleteCase(assistant, case1), false);
  assert.equal(canCreateCase(assistant), false);

  // Admin manages system, but cannot read unassigned case without explicit assignment
  assert.equal(canManageAdmin(admin), true);
  assert.equal(canManageAdmin(smirnova), false);
  assert.equal(canReadCase(admin, case1), false);

  // Offboarded employee loses all access immediately
  const disabled = { ...smirnova, isActive: false };
  assert.equal(canReadCase(disabled, case1), false);
  assert.equal(canEditCase(disabled, case1), false);

  // Soft-deleted case is inaccessible
  const deletedCase = { ...case1, deletedAt: new Date() };
  assert.equal(canReadCase(smirnova, deletedCase), false);
});

test("rejects unknown fields (BOPLA/Mass Assignment), empty patches, and malformed UUIDs", () => {
  assert.equal(isUuid("09db68ed-8455-4a2a-a8ef-a2f367b0d111"), true);
  assert.equal(isUuid("not-a-uuid"), false);

  assert.equal(PatchCaseSchema.safeParse({ status: "CLOSED" }).success, true);
  assert.equal(PatchCaseSchema.safeParse({}).success, false);
  assert.equal(PatchCaseSchema.safeParse({ status: "done" }).success, false);
  assert.equal(PatchCaseSchema.safeParse({ status: "CLOSED", isAdmin: true }).success, false);
  assert.equal(PatchCaseSchema.safeParse({ title: "  пробелы по краям  " }).success, false);
  assert.equal(PatchCaseSchema.safeParse({ title: "две\nстроки" }).success, false);

  assert.equal(
    CreateCaseSchema.safeParse({
      title: "Спор по договору аренды",
      description: "Взыскание задолженности по арендным платежам за 2026 год.",
      category: "Арбитражный спор",
      clientName: "ООО «Тест»",
      lawyerId: "attacker-injected-id",
    }).success,
    false,
  );
});
