import net from "node:net";

export interface SeedEmailMessage {
  messageId: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  category: "client" | "court" | "counterparty";
  participants: string;
  body: string;
}

export const INITIAL_CORPORATE_EMAILS: SeedEmailMessage[] = [
  {
    messageId: "<case001-client-1@pravo.local>",
    threadId: "thread-case001-client",
    from: "Иван Петров <client@severtreid.example>",
    to: "Анна Смирнова <anna@example.test>",
    subject: "Документы по договору поставки № 24",
    date: "Mon, 02 Nov 2026 09:00:00 +0000",
    category: "client",
    participants: "Иван Петров · ООО «Север Трейд»",
    body: "Добрый день! Просим помочь со взысканием задолженности по договору поставки № 24. Передали договор и товарную накладную ТОРГ-12 в файловый архив для изучения.",
  },
  {
    messageId: "<case001-client-2@pravo.local>",
    threadId: "thread-case001-client",
    from: "Анна Смирнова <anna@example.test>",
    to: "Иван Петров <client@severtreid.example>",
    subject: "Re: Документы по договору поставки № 24",
    date: "Tue, 03 Nov 2026 11:30:00 +0000",
    category: "client",
    participants: "Иван Петров · ООО «Север Трейд»",
    body: "Добрый день! Дело CASE-001 принято в работу. Для подготовки расчёта просим уточнить даты платежей и размер непогашенной задолженности.",
  },
  {
    messageId: "<case001-client-3@pravo.local>",
    threadId: "thread-case001-client",
    from: "Иван Петров <client@severtreid.example>",
    to: "Анна Смирнова <anna@example.test>",
    subject: "Re: Документы по договору поставки № 24",
    date: "Mon, 09 Nov 2026 08:15:00 +0000",
    category: "client",
    participants: "Иван Петров · ООО «Север Трейд»",
    body: "Добрый день! Сверили расчёт: основной долг составляет 450 000 рублей, неустойка 22 500 рублей. Готовы предоставить акт сверки для подачи в суд.",
  },
  {
    messageId: "<case001-court-1@pravo.local>",
    threadId: "thread-case001-court",
    from: "Канцелярия АС г. Москвы <court@arbitr.example>",
    to: "Анна Смирнова <anna@example.test>",
    subject: "Извещение о дате судебного заседания (CASE-001)",
    date: "Fri, 06 Nov 2026 10:00:00 +0000",
    category: "court",
    participants: "Канцелярия арбитражного суда",
    body: "Учебное судебное уведомление: заседание по делу А40-214890/2026 назначено на 19 ноября 2026 года. Документы по делу необходимо представить до 12 ноября 2026 года.",
  },
  {
    messageId: "<case001-counterparty-1@pravo.local>",
    threadId: "thread-case001-counterparty",
    from: "Представитель ООО «Альфа-Снаб» <buyer@alfasnab.example>",
    to: "Анна Смирнова <anna@example.test>",
    subject: "Ответ на претензию об оплате по договору № 24",
    date: "Thu, 05 Nov 2026 13:00:00 +0000",
    category: "counterparty",
    participants: "Представитель покупателя",
    body: "Добрый день. Претензия получена. Просим направить детализацию расчёта неустойки и акт сверки для рассмотрения требований в досудебном порядке.",
  },
  {
    messageId: "<case001-new-incoming@pravo.local>",
    threadId: "thread-case001-new",
    from: "Бухгалтерия ООО «Север Трейд» <buh@severtreid.example>",
    to: "Анна Смирнова <anna@example.test>",
    subject: "Дополнительный акт сверки за 3 квартал (входящее, не привязано)",
    date: "Tue, 10 Nov 2026 15:40:00 +0000",
    category: "client",
    participants: "Бухгалтерия · ООО «Север Трейд»",
    body: "Коллеги, направляем подписанный акт сверки взаимных расчётов за III квартал 2026 года. Письмо ещё не привязано к делу CASE-001 — юрист может подтвердить привязку вручную в карточке.",
  },
  {
    messageId: "<case002-client-1@pravo.local>",
    threadId: "thread-case002-client",
    from: "Сергей Кузнецов <legal@technostroy.example>",
    to: "Анна Смирнова <anna@example.test>",
    subject: "Платёжные документы по договору подряда № 88-П",
    date: "Wed, 21 Oct 2026 14:20:00 +0000",
    category: "client",
    participants: "Сергей Кузнецов · АО «ТехноСтрой»",
    body: "Направляем платёжное поручение № 412 о перечислении аванса 1 200 000 ₽. Подрядчик работы не выполнил и на связь не выходит.",
  },
  {
    messageId: "<case003-client-1@pravo.local>",
    threadId: "thread-case003-client",
    from: "Ольга Белова <ip@medlab.example>",
    to: "Дмитрий Орлов <orlov@example.test>",
    subject: "Срочно: нарушение прав на товарный знак «МедЛаб»",
    date: "Wed, 28 Oct 2026 16:45:00 +0000",
    category: "client",
    participants: "Ольга Белова · ООО «МедЛаб»",
    body: "Дмитрий, обнаружено незаконное использование нашего товарного знака № 894120 на стороннем сайте. Просим подготовить досудебную претензию.",
  },
];

function extractEmail(headerVal: string): string {
  const match = headerVal.match(/<([^>]+)>/);
  return match ? match[1] : headerVal.trim();
}

function encodeHeaderUtf8(text: string): string {
  if (/^[\x20-\x7E]*$/.test(text)) return text;
  return `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`;
}

function formatFromTo(headerVal: string): string {
  const match = headerVal.match(/^(.+?)\s*<([^>]+)>$/);
  if (!match) return headerVal;
  return `${encodeHeaderUtf8(match[1].trim())} <${match[2].trim()}>`;
}

export async function sendSmtpEmail(host: string, port: number, msg: SeedEmailMessage): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port, timeout: 4000 });
    const fromAddr = extractEmail(msg.from);
    const toAddr = extractEmail(msg.to);
    const rawData = [
      `From: ${formatFromTo(msg.from)}`,
      `To: ${formatFromTo(msg.to)}`,
      `Subject: ${encodeHeaderUtf8(msg.subject)}`,
      `Date: ${msg.date}`,
      `Message-ID: ${msg.messageId}`,
      `X-Pravo-Thread-ID: ${msg.threadId}`,
      `X-Pravo-Category: ${msg.category}`,
      `X-Pravo-Participants: ${encodeHeaderUtf8(msg.participants)}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/plain; charset=UTF-8`,
      `Content-Transfer-Encoding: base64`,
      ``,
      Buffer.from(msg.body, "utf8").toString("base64"),
      `.`,
    ].join("\r\n");

    const commands = [
      `EHLO pravo-crm.local`,
      `MAIL FROM:<${fromAddr}>`,
      `RCPT TO:<${toAddr}>`,
      `DATA`,
      rawData,
      `QUIT`,
    ];

    let step = 0;
    let buffer = "";

    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error(`SMTP timeout connecting to ${host}:${port}`));
    });
    socket.on("error", reject);
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\r\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line || /^\d{3}-/.test(line)) continue;
        const code = Number(line.slice(0, 3));
        if (code >= 400) {
          socket.destroy();
          reject(new Error(`SMTP error ${line}`));
          return;
        }
        if (step < commands.length) {
          socket.write(`${commands[step]}\r\n`);
          step++;
        } else {
          socket.end();
          resolve();
        }
      }
    });
    socket.on("close", () => {
      if (step >= commands.length) resolve();
    });
  });
}

async function main() {
  const host = process.env.MAILPIT_SMTP_HOST ?? "127.0.0.1";
  const port = Number(process.env.MAILPIT_SMTP_PORT ?? "1025");
  const apiUrl = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:8025";

  // Check if Mailpit already has messages so seeding is idempotent
  try {
    const res = await fetch(`${apiUrl}/api/v1/messages?limit=1`, { signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      const json = (await res.json()) as { total?: number };
      if ((json.total ?? 0) >= INITIAL_CORPORATE_EMAILS.length) {
        console.log(`Mailpit already has ${json.total} messages; skipping duplicate seed.`);
        return;
      }
    }
  } catch {
    // proceed to try SMTP
  }

  for (const msg of INITIAL_CORPORATE_EMAILS) {
    await sendSmtpEmail(host, port, msg);
  }
  console.log(`Seeded ${INITIAL_CORPORATE_EMAILS.length} corporate emails into Mailpit (${host}:${port}).`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Failed to seed Mailpit:", err.message);
    process.exitCode = 1;
  });
}
