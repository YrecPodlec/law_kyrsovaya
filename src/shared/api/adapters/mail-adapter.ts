import "server-only";
import { ImapFlow } from "imapflow";
import { getDb } from "../db";
import { getMetrics } from "../observability/metrics";
import { logEvent } from "../observability/logger";
import { isOutageSimulated } from "../settings";
import { INITIAL_CORPORATE_EMAILS, sendSmtpEmail, type SeedEmailMessage } from "../../../../scripts/seed-mailpit";

const MOCK_INBOX_SETTING_KEY = "mock_inbox_extras";

export type MailProviderType = "mailpit" | "imap" | "mock";

export interface ExternalMailMessage {
  externalMessageId: string;
  externalThreadId: string;
  subject: string;
  sender: string;
  participants: string;
  category: "client" | "court" | "counterparty";
  receivedAt: string;
  body: string;
  sourceKey: string;
}

export interface MailFetchResult {
  available: boolean;
  provider: MailProviderType;
  degradedReason?: string;
  messages: ExternalMailMessage[];
}

const MAIL_TIMEOUT_MS = Number(process.env.MAIL_ADAPTER_TIMEOUT_MS ?? "2500");

export function getMailProvider(): MailProviderType {
  const configured = process.env.MAIL_PROVIDER?.toLowerCase();
  if (configured === "imap" || configured === "mailpit" || configured === "mock") {
    return configured;
  }
  if (process.env.MAILPIT_API_URL) return "mailpit";
  if (process.env.IMAP_HOST) return "imap";
  return "mock";
}

function stripHtmlUnsafe(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function inferCategory(subject: string, sender: string): "client" | "court" | "counterparty" {
  const hay = `${subject} ${sender}`.toLocaleLowerCase("ru");
  if (hay.includes("суд") || hay.includes("arbitr") || hay.includes("канцеляр") || hay.includes("заседан")) {
    return "court";
  }
  if (hay.includes("претенз") || hay.includes("альфа-снаб") || hay.includes("покупател") || hay.includes("ответчик")) {
    return "counterparty";
  }
  return "client";
}

async function toMockMessages(): Promise<ExternalMailMessage[]> {
  const base: ExternalMailMessage[] = INITIAL_CORPORATE_EMAILS.map((m) => ({
    externalMessageId: m.messageId,
    externalThreadId: m.threadId,
    subject: m.subject,
    sender: m.from,
    participants: m.participants,
    category: m.category,
    receivedAt: new Date(m.date).toISOString(),
    body: m.body,
    sourceKey: "mail",
  }));
  try {
    const row = await getDb().systemSetting.findUnique({ where: { key: MOCK_INBOX_SETTING_KEY } });
    if (row?.value) {
      const extras = JSON.parse(row.value) as ExternalMailMessage[];
      return [...extras, ...base];
    }
  } catch {
    // ignore DB errors and return static seed list
  }
  return base;
}

interface MailpitListResponse {
  messages?: Array<{
    ID: string;
    MessageID: string;
    From?: { Name?: string; Address?: string };
    To?: Array<{ Name?: string; Address?: string }>;
    Subject?: string;
    Created?: string;
    Snippet?: string;
  }>;
}

interface MailpitDetailResponse {
  ID: string;
  MessageID: string;
  From?: { Name?: string; Address?: string };
  Subject?: string;
  Date?: string;
  Text?: string;
  HTML?: string;
  Headers?: Record<string, string[]>;
}

async function fetchFromMailpit(traceId: string): Promise<ExternalMailMessage[]> {
  const baseUrl = (process.env.MAILPIT_API_URL || "http://127.0.0.1:8025").replace(/\/$/, "");
  const listRes = await fetch(`${baseUrl}/api/v1/messages?limit=40`, {
    headers: { "X-Request-ID": traceId },
    signal: AbortSignal.timeout(MAIL_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!listRes.ok) {
    throw new Error(`Mailpit HTTP ${listRes.status}`);
  }
  const listData = (await listRes.json()) as MailpitListResponse;
  const rows = listData.messages ?? [];

  const detailed = await Promise.all(
    rows.map(async (row): Promise<ExternalMailMessage> => {
      const detailRes = await fetch(`${baseUrl}/api/v1/message/${encodeURIComponent(row.ID)}`, {
        headers: { "X-Request-ID": traceId },
        signal: AbortSignal.timeout(MAIL_TIMEOUT_MS),
        cache: "no-store",
      });
      const detail = detailRes.ok ? ((await detailRes.json()) as MailpitDetailResponse) : null;
      const fromName = detail?.From?.Name || row.From?.Name || "";
      const fromAddr = detail?.From?.Address || row.From?.Address || "unknown@pravo.local";
      const sender = fromName ? `${fromName} <${fromAddr}>` : fromAddr;
      const subject = detail?.Subject || row.Subject || "(без темы)";
      const rawMsgId = detail?.MessageID || row.MessageID || row.ID;
      const externalMessageId = rawMsgId.startsWith("<") ? rawMsgId : `<${rawMsgId}>`;

      const customThread = detail?.Headers?.["X-Pravo-Thread-Id"]?.[0] || detail?.Headers?.["X-Pravo-Thread-ID"]?.[0];
      const normalizedSubject = subject.replace(/^(re|fwd|fw):\s*/i, "").trim().toLowerCase();
      const externalThreadId = customThread || `thread-${Buffer.from(normalizedSubject).toString("base64url").slice(0, 24)}`;

      const customCat = detail?.Headers?.["X-Pravo-Category"]?.[0];
      const category: "client" | "court" | "counterparty" =
        customCat === "client" || customCat === "court" || customCat === "counterparty"
          ? customCat
          : inferCategory(subject, sender);

      const customPart = detail?.Headers?.["X-Pravo-Participants"]?.[0];
      const participants = customPart || fromName || fromAddr;

      const safeText = detail?.Text?.trim() || (detail?.HTML ? stripHtmlUnsafe(detail.HTML) : row.Snippet || "");
      const receivedAt = new Date(detail?.Date || row.Created || Date.now()).toISOString();

      return {
        externalMessageId,
        externalThreadId,
        subject,
        sender,
        participants,
        category,
        receivedAt,
        body: safeText,
        sourceKey: "mail",
      };
    }),
  );

  return detailed;
}

async function fetchFromImap(): Promise<ExternalMailMessage[]> {
  const host = process.env.IMAP_HOST;
  const port = Number(process.env.IMAP_PORT ?? "993");
  const user = process.env.IMAP_USER;
  const pass = process.env.IMAP_PASS;
  if (!host || !user || !pass) {
    throw new Error("IMAP_HOST, IMAP_USER and IMAP_PASS must be set when MAIL_PROVIDER=imap");
  }

  const client = new ImapFlow({
    host,
    port,
    secure: process.env.IMAP_TLS !== "false",
    auth: { user, pass },
    logger: false,
    connectionTimeout: MAIL_TIMEOUT_MS,
    greetingTimeout: MAIL_TIMEOUT_MS,
  });

  await client.connect();
  const messages: ExternalMailMessage[] = [];
  const lock = await client.getMailboxLock("INBOX", { readOnly: true });
  try {
    const total = client.mailbox && typeof client.mailbox !== "boolean" ? client.mailbox.exists : 0;
    if (total > 0) {
      const startSeq = Math.max(1, total - 24);
      for await (const msg of client.fetch(`${startSeq}:*`, { envelope: true, source: true })) {
        const env = msg.envelope;
        const fromFirst = env?.from?.[0];
        const sender = fromFirst?.name
          ? `${fromFirst.name} <${fromFirst.address ?? ""}>`
          : fromFirst?.address ?? "unknown";
        const subject = env?.subject || "(без темы)";
        const externalMessageId = env?.messageId || `<imap-${msg.uid}@${host}>`;
        const normalizedSubject = subject.replace(/^(re|fwd|fw):\s*/i, "").trim().toLowerCase();
        const externalThreadId = `imap-${Buffer.from(normalizedSubject).toString("base64url").slice(0, 24)}`;
        const rawSource = msg.source?.toString("utf8") ?? "";
        const bodyPart = rawSource.split(/\r?\n\r?\n/).slice(1).join("\n").slice(0, 1200);

        messages.push({
          externalMessageId,
          externalThreadId,
          subject,
          sender,
          participants: fromFirst?.name || fromFirst?.address || sender,
          category: inferCategory(subject, sender),
          receivedAt: new Date(env?.date ?? Date.now()).toISOString(),
          body: stripHtmlUnsafe(bodyPart) || "Текстовое содержимое получено в режиме read-only IMAP.",
          sourceKey: "mail",
        });
      }
    }
  } finally {
    lock.release();
    await client.logout();
  }
  return messages;
}

export async function listCorporateMail(traceId: string): Promise<MailFetchResult> {
  const provider = getMailProvider();
  const start = performance.now();
  const metrics = getMetrics();

  if (await isOutageSimulated("mail_outage")) {
    metrics.dependencyErrorsTotal.inc({ target: "mail", error_type: "simulated_outage" });
    metrics.degradedModeActive.set({ source: "mail" }, 1);
    logEvent("ERROR", "integration.mail_timeout", "Simulated mail adapter outage active", {
      trace_id: traceId,
      provider,
      timeout_ms: MAIL_TIMEOUT_MS,
    });
    logEvent("WARN", "integration.degraded_enabled", "Mail degraded mode active; case card stays available", {
      trace_id: traceId,
      source: "mail",
    });
    return {
      available: false,
      provider,
      degradedReason: "Почтовый адаптер временно недоступен (режим деградации). Карточка дела, таймлайн и архив работают штатно.",
      messages: [],
    };
  }

  try {
    let messages: ExternalMailMessage[];
    if (provider === "mailpit") {
      messages = await fetchFromMailpit(traceId);
    } else if (provider === "imap") {
      messages = await fetchFromImap();
    } else {
      messages = await toMockMessages();
    }
    metrics.dependencyDurationSeconds.observe({ target: "mail" }, (performance.now() - start) / 1000);
    metrics.degradedModeActive.set({ source: "mail" }, 0);
    return { available: true, provider, messages };
  } catch (error) {
    metrics.dependencyDurationSeconds.observe({ target: "mail" }, (performance.now() - start) / 1000);
    metrics.dependencyErrorsTotal.inc({ target: "mail", error_type: "timeout_or_connection" });
    metrics.degradedModeActive.set({ source: "mail" }, 1);
    logEvent("ERROR", "integration.mail_timeout", "Mail adapter call failed", {
      trace_id: traceId,
      provider,
      timeout_ms: MAIL_TIMEOUT_MS,
      error: error instanceof Error ? error.message : String(error),
    });
    logEvent("WARN", "integration.degraded_enabled", "Mail adapter fell back to degraded mode", {
      trace_id: traceId,
      source: "mail",
    });
    return {
      available: false,
      provider,
      degradedReason: `Нет связи с почтовым сервером (${provider}). Показаны сохранённые в PostgreSQL привязки без загрузки тел писем.`,
      messages: [],
    };
  }
}

export async function checkMailHealth(traceId: string): Promise<{ status: "up" | "degraded"; provider: MailProviderType; detail: string }> {
  const res = await listCorporateMail(traceId);
  if (res.available) {
    return {
      status: "up",
      provider: res.provider,
      detail: `Подключён (${res.provider}), доступно писем: ${res.messages.length}`,
    };
  }
  return {
    status: "degraded",
    provider: res.provider,
    detail: res.degradedReason ?? "Почтовый сервер недоступен",
  };
}

export async function sendLiveDemoEmail(params: {
  from?: string;
  subject: string;
  body: string;
  category?: "client" | "court" | "counterparty";
  participants?: string;
}): Promise<{ delivered: boolean; messageId: string; detail: string }> {
  const provider = getMailProvider();
  const messageId = `<live-${Date.now()}@pravo.local>`;
  const threadId = `thread-live-${Date.now()}`;
  const from = params.from || "Канцелярия АС г. Москвы <court@arbitr.example>";
  const participants = params.participants || "Канцелярия арбитражного суда";
  const category = params.category ?? "court";

  if (provider === "mock") {
    const db = getDb();
    const row = await db.systemSetting.findUnique({ where: { key: MOCK_INBOX_SETTING_KEY } });
    const existing = row?.value ? (JSON.parse(row.value) as ExternalMailMessage[]) : [];
    const created: ExternalMailMessage = {
      externalMessageId: messageId,
      externalThreadId: threadId,
      subject: params.subject,
      sender: from,
      participants,
      category,
      receivedAt: new Date().toISOString(),
      body: stripHtmlUnsafe(params.body),
      sourceKey: "mail",
    };
    const next = [created, ...existing].slice(0, 30);
    await db.systemSetting.upsert({
      where: { key: MOCK_INBOX_SETTING_KEY },
      update: { value: JSON.stringify(next) },
      create: { key: MOCK_INBOX_SETTING_KEY, value: JSON.stringify(next) },
    });
    return {
      delivered: true,
      messageId,
      detail: "Письмо доставлено во встроенный корпоративный ящик адаптера (облачный режим Vercel).",
    };
  }

  const host = process.env.MAILPIT_SMTP_HOST ?? "127.0.0.1";
  const port = Number(process.env.MAILPIT_SMTP_PORT ?? "1025");
  const msg: SeedEmailMessage = {
    messageId,
    threadId,
    from,
    to: "Анна Смирнова <anna@example.test>",
    subject: params.subject,
    date: new Date().toUTCString(),
    category,
    participants,
    body: params.body,
  };
  await sendSmtpEmail(host, port, msg);
  return { delivered: true, messageId, detail: `Письмо доставлено на SMTP ${host}:${port}` };
}

export async function seedMailpitFromApp(): Promise<{ count: number; skipped: boolean }> {
  if (getMailProvider() === "mock") {
    const existing = await toMockMessages();
    return { count: existing.length, skipped: true };
  }
  const host = process.env.MAILPIT_SMTP_HOST ?? "127.0.0.1";
  const port = Number(process.env.MAILPIT_SMTP_PORT ?? "1025");
  const apiUrl = (process.env.MAILPIT_API_URL || "http://127.0.0.1:8025").replace(/\/$/, "");

  const res = await fetch(`${apiUrl}/api/v1/messages?limit=1`, { signal: AbortSignal.timeout(MAIL_TIMEOUT_MS) });
  if (res.ok) {
    const json = (await res.json()) as { total?: number };
    if ((json.total ?? 0) >= INITIAL_CORPORATE_EMAILS.length) {
      return { count: json.total ?? 0, skipped: true };
    }
  }
  for (const msg of INITIAL_CORPORATE_EMAILS) {
    await sendSmtpEmail(host, port, msg);
  }
  return { count: INITIAL_CORPORATE_EMAILS.length, skipped: false };
}
