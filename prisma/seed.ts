import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/shared/api/generated/prisma/client";

const connectionString =
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required. Run `npm run db:local` or `docker compose up -d postgres` first.");
}

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString, max: 5, connectionTimeoutMillis: 20000 }),
});

async function main() {
  // Run idempotent upserts directly (no single interactive $transaction that can hit 5s timeout over WAN to Neon).
  // 1. Clients
  const [severTrade, technoStroy, medLab] = await Promise.all([
    db.client.upsert({
      where: { id: "demo-client" },
      update: { name: "ООО «Север Трейд»", inn: "7704123456", email: "client@severtreid.example" },
      create: { id: "demo-client", name: "ООО «Север Трейд»", inn: "7704123456", email: "client@severtreid.example" },
    }),
    db.client.upsert({
      where: { id: "client-technostroy" },
      update: { name: "АО «ТехноСтрой»", inn: "7705221100", email: "legal@technostroy.example" },
      create: { id: "client-technostroy", name: "АО «ТехноСтрой»", inn: "7705221100", email: "legal@technostroy.example" },
    }),
    db.client.upsert({
      where: { id: "client-medlab" },
      update: { name: "ООО «МедЛаб»", inn: "7710443322", email: "ip@medlab.example" },
      create: { id: "client-medlab", name: "ООО «МедЛаб»", inn: "7710443322", email: "ip@medlab.example" },
    }),
  ]);

  // 2. Corporate employees mapped from AD groups
  const [smirnova, orlov, morozova, volkov] = await Promise.all([
    db.lawyer.upsert({
      where: { email: "anna@example.test" },
      update: {
        oidcSub: "emp-smirnova",
        name: "Анна Смирнова",
        role: "LAWYER",
        adGroup: "PRAVO_LAWYERS",
        isActive: true,
      },
      create: {
        id: "user-smirnova",
        oidcSub: "emp-smirnova",
        name: "Анна Смирнова",
        email: "anna@example.test",
        role: "LAWYER",
        adGroup: "PRAVO_LAWYERS",
        isActive: true,
      },
    }),
    db.lawyer.upsert({
      where: { email: "orlov@example.test" },
      update: {
        oidcSub: "emp-orlov",
        name: "Дмитрий Орлов",
        role: "LAWYER",
        adGroup: "PRAVO_LAWYERS",
        isActive: true,
      },
      create: {
        id: "user-orlov",
        oidcSub: "emp-orlov",
        name: "Дмитрий Орлов",
        email: "orlov@example.test",
        role: "LAWYER",
        adGroup: "PRAVO_LAWYERS",
        isActive: true,
      },
    }),
    db.lawyer.upsert({
      where: { email: "morozova@example.test" },
      update: {
        oidcSub: "emp-morozova",
        name: "Елена Морозова",
        role: "ASSISTANT",
        adGroup: "PRAVO_ASSISTANTS",
        isActive: true,
      },
      create: {
        id: "user-morozova",
        oidcSub: "emp-morozova",
        name: "Елена Морозова",
        email: "morozova@example.test",
        role: "ASSISTANT",
        adGroup: "PRAVO_ASSISTANTS",
        isActive: true,
      },
    }),
    db.lawyer.upsert({
      where: { email: "admin@example.test" },
      update: {
        oidcSub: "emp-volkov",
        name: "Игорь Волков",
        role: "ADMIN",
        adGroup: "PRAVO_ADMINS",
        isActive: true,
      },
      create: {
        id: "user-volkov",
        oidcSub: "emp-volkov",
        name: "Игорь Волков",
        email: "admin@example.test",
        role: "ADMIN",
        adGroup: "PRAVO_ADMINS",
        isActive: true,
      },
    }),
  ]);

  // 3. Legal cases (3 realistic cases for RBAC & BOLA demonstration)
  const [case1, case2, case3] = await Promise.all([
    db.legalCase.upsert({
      where: { number: "CASE-001" },
      update: { deletedAt: null },
      create: {
        id: "09db68ed-8455-4a2a-a8ef-a2f367b0d111",
        number: "CASE-001",
        title: "Спор по договору поставки",
        description:
          "Взыскание задолженности и неустойки за нарушение сроков оплаты по договору поставки № 24. Подготовка документов и представление интересов клиента в арбитражном суде.",
        category: "Арбитражный спор",
        status: "IN_PROGRESS",
        openedAt: new Date("2026-11-02"),
        clientId: severTrade.id,
        lawyerId: smirnova.id,
      },
    }),
    db.legalCase.upsert({
      where: { number: "CASE-002" },
      update: { deletedAt: null },
      create: {
        id: "1b7e4c10-9c1f-4d32-9e6a-81c92a40b222",
        number: "CASE-002",
        title: "Взыскание неотработанного аванса по подряду",
        description:
          "Досудебное и судебное урегулирование возврата авансового платежа 1 200 000 ₽ после одностороннего расторжения договора строительного подряда № 88-П.",
        category: "Подрядный спор",
        status: "ON_HOLD",
        openedAt: new Date("2026-10-18"),
        clientId: technoStroy.id,
        lawyerId: smirnova.id,
      },
    }),
    db.legalCase.upsert({
      where: { number: "CASE-003" },
      update: { deletedAt: null },
      create: {
        id: "2c9a18f4-42e6-4a7b-8f1d-55a81c90c333",
        number: "CASE-003",
        title: "Защита исключительного права на товарный знак",
        description:
          "Пресечение незаконного использования сходного обозначения и взыскание компенсации по ст. 1515 ГК РФ. Конфиденциальное дело отдельной практики интеллектуальной собственности.",
        category: "Интеллектуальная собственность",
        status: "IN_PROGRESS",
        openedAt: new Date("2026-10-28"),
        clientId: medLab.id,
        lawyerId: orlov.id,
      },
    }),
  ]);

  // 4. Case assignments (CaseMember — BOLA enforcement)
  const memberships = [
    { caseId: case1.id, lawyerId: smirnova.id, access: "OWNER" as const },
    { caseId: case1.id, lawyerId: morozova.id, access: "VIEWER" as const },
    { caseId: case2.id, lawyerId: smirnova.id, access: "OWNER" as const },
    { caseId: case2.id, lawyerId: morozova.id, access: "VIEWER" as const },
    { caseId: case3.id, lawyerId: orlov.id, access: "OWNER" as const },
  ];
  await Promise.all(
    memberships.map((m) =>
      db.caseMember.upsert({
        where: { caseId_lawyerId: { caseId: m.caseId, lawyerId: m.lawyerId } },
        update: { access: m.access },
        create: m,
      }),
    ),
  );

  // 5. Case timeline events
  const events = [
    { id: "case-opened", caseId: case1.id, kind: "OPENED" as const, date: "2026-11-02", title: "Открытие дела", description: "Обращение клиента зарегистрировано. Дело принято в работу." },
    { id: "documents-deadline", caseId: case1.id, kind: "DEADLINE" as const, date: "2026-11-12", title: "Срок подачи документов", description: "Подготовить и направить в суд документы по делу." },
    { id: "scheduled-hearing", caseId: case1.id, kind: "HEARING" as const, date: "2026-11-19", title: "Запланированное заседание", description: "Рассмотрение спора в арбитражном суде." },
    { id: "case2-opened", caseId: case2.id, kind: "OPENED" as const, date: "2026-10-18", title: "Принятие дела в работу", description: "Проведён первичный аудит договора № 88-П и платёжного поручения." },
    { id: "case2-claim", caseId: case2.id, kind: "DEADLINE" as const, date: "2026-11-25", title: "Истечение срока ответа на претензию", description: "Контрольная дата досудебного урегулирования перед подачей иска." },
    { id: "case3-opened", caseId: case3.id, kind: "OPENED" as const, date: "2026-10-28", title: "Регистрация спора по ТЗ", description: "Зафиксированы факты нарушения исключительного права на товарный знак № 894120." },
    { id: "case3-pretrial", caseId: case3.id, kind: "DEADLINE" as const, date: "2026-12-05", title: "Срок ответа на досудебную претензию", description: "Ожидание ответа нарушителя в 30-дневный срок по ч. 5 ст. 4 АПК РФ." },
  ];
  await Promise.all(
    events.map((ev) =>
      db.caseEvent.upsert({
        where: { id: ev.id },
        update: {},
        create: {
          id: ev.id,
          caseId: ev.caseId,
          kind: ev.kind,
          date: new Date(ev.date),
          title: ev.title,
          description: ev.description,
        },
      }),
    ),
  );

  // 6. SSOT Document bindings (6 for CASE-001, 2 for CASE-002, 2 for CASE-003; ARCH-2026-007 stays unlinked for manual link demo!)
  const docs = [
    { caseId: case1.id, folderId: "contracts", externalId: "ARCH-2026-001", name: "Договор поставки № 24", format: "PDF", sizeLabel: "240 КБ", mimeType: "application/pdf", version: 1, updated: "2026-11-02", by: smirnova.id },
    { caseId: case1.id, folderId: "appendices", externalId: "ARCH-2026-002", name: "Спецификация к договору № 24", format: "PDF", sizeLabel: "96 КБ", mimeType: "application/pdf", version: 1, updated: "2026-11-03", by: smirnova.id },
    { caseId: case1.id, folderId: "court", externalId: "ARCH-2026-003", name: "Проект искового заявления", format: "DOCX", sizeLabel: "48 КБ", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", version: 2, updated: "2026-11-09", by: smirnova.id },
    { caseId: case1.id, folderId: "court", externalId: "ARCH-2026-004", name: "Извещение о заседании", format: "PDF", sizeLabel: "112 КБ", mimeType: "application/pdf", version: 1, updated: "2026-11-06", by: smirnova.id },
    { caseId: case1.id, folderId: "evidence", externalId: "ARCH-2026-005", name: "Товарная накладная ТОРГ-12", format: "PDF", sizeLabel: "185 КБ", mimeType: "application/pdf", version: 1, updated: "2026-11-04", by: smirnova.id },
    { caseId: case1.id, folderId: "evidence", externalId: "ARCH-2026-006", name: "Расчёт задолженности и неустойки", format: "XLSX", sizeLabel: "32 КБ", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", version: 1, updated: "2026-11-08", by: smirnova.id },
    { caseId: case2.id, folderId: "contracts", externalId: "ARCH-2026-008", name: "Договор подряда № 88-П (АО «ТехноСтрой»)", format: "PDF", sizeLabel: "310 КБ", mimeType: "application/pdf", version: 1, updated: "2026-10-18", by: smirnova.id },
    { caseId: case2.id, folderId: "evidence", externalId: "ARCH-2026-009", name: "Платёжное поручение № 412 (аванс)", format: "PDF", sizeLabel: "74 КБ", mimeType: "application/pdf", version: 1, updated: "2026-10-21", by: smirnova.id },
    { caseId: case3.id, folderId: "contracts", externalId: "ARCH-2026-010", name: "Свидетельство на товарный знак № 894120 (ООО «МедЛаб»)", format: "PDF", sizeLabel: "415 КБ", mimeType: "application/pdf", version: 1, updated: "2026-10-28", by: orlov.id },
    { caseId: case3.id, folderId: "court", externalId: "ARCH-2026-011", name: "Досудебная претензия о нарушении исключительного права", format: "DOCX", sizeLabel: "62 КБ", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", version: 1, updated: "2026-11-05", by: orlov.id },
  ];
  await Promise.all(
    docs.map((d) =>
      db.document.upsert({
        where: { caseId_sourceKey_externalId: { caseId: d.caseId, sourceKey: "archive-fs", externalId: d.externalId } },
        update: {},
        create: {
          caseId: d.caseId,
          folderId: d.folderId,
          name: d.name,
          format: d.format,
          sizeLabel: d.sizeLabel,
          mimeType: d.mimeType,
          sourceKey: "archive-fs",
          externalId: d.externalId,
          documentVersion: d.version,
          updatedAtSource: new Date(d.updated),
          linkedById: d.by,
        },
      }),
    ),
  );

  // 7. SSOT Email bindings (linked by stable Message-ID / Thread-ID)
  const emails = [
    { caseId: case1.id, category: "client", msgId: "<case001-client-1@pravo.local>", threadId: "thread-case001-client", subject: "Документы по договору поставки № 24", sender: "Иван Петров <client@severtreid.example>", participants: "Иван Петров · ООО «Север Трейд»", receivedAt: "2026-11-02T09:00:00Z", by: smirnova.id },
    { caseId: case1.id, category: "client", msgId: "<case001-client-2@pravo.local>", threadId: "thread-case001-client", subject: "Re: Документы по договору поставки № 24", sender: "Анна Смирнова <anna@example.test>", participants: "Иван Петров · ООО «Север Трейд»", receivedAt: "2026-11-03T11:30:00Z", by: smirnova.id },
    { caseId: case1.id, category: "client", msgId: "<case001-client-3@pravo.local>", threadId: "thread-case001-client", subject: "Re: Документы по договору поставки № 24", sender: "Иван Петров <client@severtreid.example>", participants: "Иван Петров · ООО «Север Трейд»", receivedAt: "2026-11-09T08:15:00Z", by: smirnova.id },
    { caseId: case1.id, category: "court", msgId: "<case001-court-1@pravo.local>", threadId: "thread-case001-court", subject: "Извещение о дате судебного заседания (CASE-001)", sender: "Канцелярия АС г. Москвы <court@arbitr.example>", participants: "Канцелярия арбитражного суда", receivedAt: "2026-11-06T10:00:00Z", by: smirnova.id },
    { caseId: case1.id, category: "counterparty", msgId: "<case001-counterparty-1@pravo.local>", threadId: "thread-case001-counterparty", subject: "Ответ на претензию об оплате по договору № 24", sender: "Представитель ООО «Альфа-Снаб» <buyer@alfasnab.example>", participants: "Представитель покупателя", receivedAt: "2026-11-05T13:00:00Z", by: smirnova.id },
    { caseId: case2.id, category: "client", msgId: "<case002-client-1@pravo.local>", threadId: "thread-case002-client", subject: "Платёжные документы по договору подряда № 88-П", sender: "Сергей Кузнецов <legal@technostroy.example>", participants: "Сергей Кузнецов · АО «ТехноСтрой»", receivedAt: "2026-10-21T14:20:00Z", by: smirnova.id },
    { caseId: case3.id, category: "client", msgId: "<case003-client-1@pravo.local>", threadId: "thread-case003-client", subject: "Срочно: нарушение прав на товарный знак «МедЛаб»", sender: "Ольга Белова <ip@medlab.example>", participants: "Ольга Белова · ООО «МедЛаб»", receivedAt: "2026-10-28T16:45:00Z", by: orlov.id },
  ];
  await Promise.all(
    emails.map((em) =>
      db.email.upsert({
        where: { caseId_sourceKey_externalMessageId: { caseId: em.caseId, sourceKey: "mail", externalMessageId: em.msgId } },
        update: {},
        create: {
          caseId: em.caseId,
          category: em.category,
          sourceKey: "mail",
          externalMessageId: em.msgId,
          externalThreadId: em.threadId,
          subject: em.subject,
          sender: em.sender,
          participants: em.participants,
          receivedAt: new Date(em.receivedAt),
          linkedById: em.by,
        },
      }),
    ),
  );

  // 8. Default system settings for outage simulation
  await Promise.all([
    db.systemSetting.upsert({ where: { key: "mail_outage" }, update: {}, create: { key: "mail_outage", value: "false" } }),
    db.systemSetting.upsert({ where: { key: "archive_outage" }, update: {}, create: { key: "archive_outage", value: "false" } }),
  ]);

  // 9. Initial baseline audit record (idempotent)
  const auditCount = await db.auditLog.count();
  if (auditCount === 0) {
    await db.auditLog.createMany({
      data: [
        {
          traceId: "seed-init-0001",
          actorId: volkov.id,
          actorSub: volkov.oidcSub,
          actorRole: volkov.role,
          event: "system.seed_initialized",
          outcome: "ALLOWED",
          resourceType: "System",
          resourceId: "pravo-crm",
          route: "prisma/seed",
          detail: "Инициализированы учебные дела CASE-001..CASE-003, роли AD и привязки SSOT.",
        },
        {
          traceId: "seed-init-0002",
          actorId: smirnova.id,
          actorSub: smirnova.oidcSub,
          actorRole: smirnova.role,
          event: "case.material_linked",
          outcome: "ALLOWED",
          resourceType: "Document",
          resourceId: "ARCH-2026-001",
          route: "/api/v1/cases/09db68ed-8455-4a2a-a8ef-a2f367b0d111/materials",
          detail: "Первичная привязка договора поставки № 24 из файлового архива.",
        },
      ],
    });
  }

  console.log("Seed ready: 4 employees (AD roles), 3 clients, 3 cases (CASE-001..003), events, SSOT bindings and audit log.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
