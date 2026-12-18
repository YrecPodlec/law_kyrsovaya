import "server-only";
import { getDb } from "./db";
import { canEditCase, canReadCase, type AuthActor } from "../lib/rbac";
import { caseStatusLabelRu } from "../lib/validation";
import { listArchiveCatalog, readArchiveDocument } from "./adapters/archive-adapter";
import { listCorporateMail } from "./adapters/mail-adapter";
import type { LegalCase } from "@/entities/legal-case";
import type { CaseDocument, CaseFolder } from "@/entities/case-document";
import type { EmailThread } from "@/entities/email-thread";

export interface CaseSummaryItem {
  id: string;
  number: string;
  title: string;
  statusCode: "IN_PROGRESS" | "ON_HOLD" | "CLOSED";
  status: string;
  description: string;
  client: string;
  lawyer: string;
  category: string;
  openedAt: string;
  asOf: string;
  canEdit: boolean;
  documentCount: number;
  threadCount: number;
  events: LegalCase["events"];
}

export interface LoadedCaseBundle {
  caseId: string;
  statusCode: "IN_PROGRESS" | "ON_HOLD" | "CLOSED";
  canEdit: boolean;
  legalCase: LegalCase;
  documentCount: number;
  threadCount: number;
}

export const STANDARD_CASE_FOLDERS: Omit<CaseFolder, "caseNumber">[] = [
  { id: "contracts", name: "Договоры" },
  { id: "appendices", name: "Приложения", parentId: "contracts" },
  { id: "court", name: "Судебные документы" },
  { id: "evidence", name: "Доказательства" },
];

export function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getReferenceDate(): string {
  return process.env.DEMO_AS_OF_DATE ?? "2026-11-09";
}

function mapEventKind(kind: "OPENED" | "DEADLINE" | "HEARING"): "opened" | "deadline" | "hearing" {
  if (kind === "OPENED") return "opened";
  if (kind === "DEADLINE") return "deadline";
  return "hearing";
}

export async function listAccessibleCases(actor: AuthActor): Promise<CaseSummaryItem[]> {
  const rows = await getDb().legalCase.findMany({
    where: {
      deletedAt: null,
      OR: [{ lawyerId: actor.id }, { members: { some: { lawyerId: actor.id } } }],
    },
    include: {
      client: true,
      lawyer: true,
      members: true,
      events: { orderBy: { date: "asc" } },
      documents: { select: { id: true } },
      emails: { select: { externalThreadId: true } },
    },
    orderBy: [{ number: "asc" }],
  });

  const asOf = getReferenceDate();

  return rows
    .filter((row) => canReadCase(actor, row))
    .map((row) => {
      const uniqueThreads = new Set(row.emails.map((e) => e.externalThreadId));
      return {
        id: row.id,
        number: row.number,
        title: row.title,
        statusCode: row.status,
        status: caseStatusLabelRu(row.status),
        description: row.description,
        client: row.client.name,
        lawyer: row.lawyer.name,
        category: row.category,
        openedAt: formatIsoDate(row.openedAt),
        asOf,
        canEdit: canEditCase(actor, row),
        documentCount: row.documents.length,
        threadCount: uniqueThreads.size,
        events: row.events.map((ev) => ({
          id: ev.id,
          date: formatIsoDate(ev.date),
          kind: mapEventKind(ev.kind),
          title: ev.title,
          description: ev.description,
        })),
      };
    });
}

export async function loadAccessibleCaseByNumber(
  actor: AuthActor,
  caseNumber: string,
): Promise<LoadedCaseBundle | null> {
  const row = await getDb().legalCase.findUnique({
    where: { number: caseNumber },
    include: {
      client: true,
      lawyer: true,
      members: true,
      events: { orderBy: { date: "asc" } },
      documents: { select: { id: true } },
      emails: { select: { externalThreadId: true } },
    },
  });

  if (!row || !canReadCase(actor, row)) {
    return null;
  }

  const uniqueThreads = new Set(row.emails.map((e) => e.externalThreadId));
  return {
    caseId: row.id,
    statusCode: row.status,
    canEdit: canEditCase(actor, row),
    documentCount: row.documents.length,
    threadCount: uniqueThreads.size,
    legalCase: {
      number: row.number,
      title: row.title,
      status: caseStatusLabelRu(row.status),
      description: row.description,
      client: row.client.name,
      lawyer: row.lawyer.name,
      category: row.category,
      openedAt: formatIsoDate(row.openedAt),
      asOf: getReferenceDate(),
      events: row.events.map((ev) => ({
        id: ev.id,
        date: formatIsoDate(ev.date),
        kind: mapEventKind(ev.kind),
        title: ev.title,
        description: ev.description,
      })),
    },
  };
}

export async function loadCaseDocumentsWithAdapter(
  caseId: string,
  caseNumber: string,
  traceId: string,
): Promise<{
  documents: (CaseDocument & { externalId: string; version: number; originalFound: boolean })[];
  folders: CaseFolder[];
  unlinkedArchiveItems: Array<{
    externalId: string;
    folderId: string;
    name: string;
    format: string;
    sizeLabel: string;
    updatedAt: string;
    version: number;
  }>;
  sourceAvailable: boolean;
  sourceProvider: string;
  degradedReason?: string;
}> {
  const [bindings, catalog] = await Promise.all([
    getDb().document.findMany({
      where: { caseId },
      orderBy: [{ updatedAtSource: "desc" }, { name: "asc" }],
    }),
    listArchiveCatalog(traceId),
  ]);

  const linkedIds = new Set(bindings.map((b) => b.externalId));

  const documents = await Promise.all(
    bindings.map(async (b) => {
      if (!catalog.available) {
        return {
          id: b.id,
          caseNumber,
          folderId: b.folderId,
          name: b.name,
          format: b.format,
          size: b.sizeLabel,
          updatedAt: formatIsoDate(b.updatedAtSource),
          content: "Файловый архив временно недоступен (режим деградации). Метаданные привязки сохранены в PostgreSQL (SSOT).",
          externalId: b.externalId,
          version: b.documentVersion,
          originalFound: false,
        };
      }
      const doc = await readArchiveDocument(b.externalId, traceId);
      return {
        id: b.id,
        caseNumber,
        folderId: b.folderId,
        name: doc.item?.name ?? b.name,
        format: doc.item?.format ?? b.format,
        size: doc.item?.sizeLabel ?? b.sizeLabel,
        updatedAt: doc.item?.updatedAt ?? formatIsoDate(b.updatedAtSource),
        content: doc.content,
        externalId: b.externalId,
        version: doc.item?.version ?? b.documentVersion,
        originalFound: doc.found,
      };
    }),
  );

  const folders: CaseFolder[] = STANDARD_CASE_FOLDERS.map((f) => ({ ...f, caseNumber }));

  const unlinkedArchiveItems = catalog.available
    ? catalog.items
        .filter((item) => !linkedIds.has(item.externalId))
        .map((item) => ({
          externalId: item.externalId,
          folderId: item.folderId,
          name: item.name,
          format: item.format,
          sizeLabel: item.sizeLabel,
          updatedAt: item.updatedAt,
          version: item.version,
        }))
    : [];

  return {
    documents,
    folders,
    unlinkedArchiveItems,
    sourceAvailable: catalog.available,
    sourceProvider: catalog.provider,
    degradedReason: catalog.degradedReason,
  };
}

export async function loadCaseMailWithAdapter(
  caseId: string,
  caseNumber: string,
  traceId: string,
): Promise<{
  threads: EmailThread[];
  unlinkedMessages: Array<{
    externalMessageId: string;
    subject: string;
    sender: string;
    participants: string;
    category: "client" | "court" | "counterparty";
    receivedAt: string;
  }>;
  sourceAvailable: boolean;
  sourceProvider: string;
  degradedReason?: string;
}> {
  const [bindings, mailResult] = await Promise.all([
    getDb().email.findMany({
      where: { caseId },
      orderBy: { receivedAt: "asc" },
    }),
    listCorporateMail(traceId),
  ]);

  const byMsgId = new Map(mailResult.messages.map((m) => [m.externalMessageId, m]));
  const linkedMsgIds = new Set(bindings.map((b) => b.externalMessageId));

  const threadMap = new Map<string, EmailThread>();
  for (const b of bindings) {
    const ext = byMsgId.get(b.externalMessageId);
    const cat =
      b.category === "court" || b.category === "counterparty" || b.category === "client" ? b.category : "client";
    const existing = threadMap.get(b.externalThreadId);
    const body = !mailResult.available
      ? "Почтовый адаптер временно недоступен (режим деградации). Отображаются сохранённые в PostgreSQL заголовки и даты привязанных писем."
      : ext?.body ?? "Оригинал письма хранится на почтовом сервере (SSOT). Запустите заполнение Mailpit или проверьте входящие.";

    const messageItem = {
      id: b.id,
      sender: ext?.sender ?? b.sender,
      date: b.receivedAt.toISOString(),
      body,
    };

    if (existing) {
      existing.messages.push(messageItem);
    } else {
      threadMap.set(b.externalThreadId, {
        id: b.externalThreadId,
        caseNumber,
        category: cat,
        subject: b.subject.replace(/^Re:\s*/i, ""),
        participants: b.participants,
        messages: [messageItem],
      });
    }
  }

  const threads = [...threadMap.values()].sort((a, b) => {
    const aMax = a.messages.reduce((m, x) => (x.date > m ? x.date : m), "");
    const bMax = b.messages.reduce((m, x) => (x.date > m ? x.date : m), "");
    return bMax.localeCompare(aMax);
  });

  const unlinkedMessages = mailResult.available
    ? mailResult.messages
        .filter((m) => !linkedMsgIds.has(m.externalMessageId))
        .map((m) => ({
          externalMessageId: m.externalMessageId,
          subject: m.subject,
          sender: m.sender,
          participants: m.participants,
          category: m.category,
          receivedAt: m.receivedAt,
        }))
    : [];

  return {
    threads,
    unlinkedMessages,
    sourceAvailable: mailResult.available,
    sourceProvider: mailResult.provider,
    degradedReason: mailResult.degradedReason,
  };
}
