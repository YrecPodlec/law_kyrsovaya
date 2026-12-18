import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { getMetrics } from "../observability/metrics";
import { logEvent } from "../observability/logger";
import { isOutageSimulated } from "../settings";

export interface ArchiveCatalogItem {
  externalId: string;
  relativePath: string;
  folderId: string;
  name: string;
  format: string;
  mimeType: string;
  sizeLabel: string;
  updatedAt: string;
  version: number;
  suggestedCaseNumber?: string;
}

export interface ArchiveFetchResult {
  available: boolean;
  provider: "local-fs" | "mock";
  degradedReason?: string;
  items: ArchiveCatalogItem[];
}

const FALLBACK_CATALOG: ArchiveCatalogItem[] = [
  { externalId: "ARCH-2026-001", relativePath: "contracts/dogovor-postavki-24.txt", folderId: "contracts", name: "Договор поставки № 24", format: "PDF", mimeType: "application/pdf", sizeLabel: "240 КБ", updatedAt: "2026-11-02", version: 1, suggestedCaseNumber: "CASE-001" },
  { externalId: "ARCH-2026-002", relativePath: "contracts/specifikaciya-24.txt", folderId: "appendices", name: "Спецификация к договору № 24", format: "PDF", mimeType: "application/pdf", sizeLabel: "96 КБ", updatedAt: "2026-11-03", version: 1, suggestedCaseNumber: "CASE-001" },
  { externalId: "ARCH-2026-003", relativePath: "court/iskovoe-zayavlenie-001.txt", folderId: "court", name: "Проект искового заявления", format: "DOCX", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", sizeLabel: "48 КБ", updatedAt: "2026-11-09", version: 2, suggestedCaseNumber: "CASE-001" },
  { externalId: "ARCH-2026-004", relativePath: "court/izveschenie-sud-001.txt", folderId: "court", name: "Извещение о заседании", format: "PDF", mimeType: "application/pdf", sizeLabel: "112 КБ", updatedAt: "2026-11-06", version: 1, suggestedCaseNumber: "CASE-001" },
  { externalId: "ARCH-2026-005", relativePath: "evidence/nakladnaya-torg12.txt", folderId: "evidence", name: "Товарная накладная ТОРГ-12", format: "PDF", mimeType: "application/pdf", sizeLabel: "185 КБ", updatedAt: "2026-11-04", version: 1, suggestedCaseNumber: "CASE-001" },
  { externalId: "ARCH-2026-006", relativePath: "evidence/raschet-zadolzhennosti.txt", folderId: "evidence", name: "Расчёт задолженности и неустойки", format: "XLSX", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", sizeLabel: "32 КБ", updatedAt: "2026-11-08", version: 1, suggestedCaseNumber: "CASE-001" },
  { externalId: "ARCH-2026-007", relativePath: "evidence/akt-sverki-2026.txt", folderId: "evidence", name: "Акт сверки взаимных расчётов (Q3 2026)", format: "PDF", mimeType: "application/pdf", sizeLabel: "138 КБ", updatedAt: "2026-11-10", version: 1, suggestedCaseNumber: "CASE-001" },
];

function getProvider(): "local-fs" | "mock" {
  return process.env.ARCHIVE_PROVIDER === "mock" ? "mock" : "local-fs";
}

function getArchiveRoot(): string {
  const configured = process.env.ARCHIVE_ROOT;
  if (configured) {
    return path.resolve(/*turbopackIgnore: true*/ configured);
  }
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), "archive-share");
}

function resolveSafePath(root: string, relativePath: string): string {
  const normalizedRoot = path.resolve(/*turbopackIgnore: true*/ root);
  const target = path.resolve(/*turbopackIgnore: true*/ normalizedRoot, relativePath);
  if (!target.startsWith(normalizedRoot + path.sep)) {
    throw new Error("Path traversal blocked by ArchiveAdapter");
  }
  return target;
}

export async function listArchiveCatalog(traceId: string): Promise<ArchiveFetchResult> {
  const provider = getProvider();
  const start = performance.now();
  const metrics = getMetrics();

  if (await isOutageSimulated("archive_outage")) {
    metrics.dependencyErrorsTotal.inc({ target: "archive", error_type: "simulated_outage" });
    metrics.degradedModeActive.set({ source: "archive" }, 1);
    logEvent("ERROR", "integration.archive_timeout", "Simulated file archive outage active", { trace_id: traceId, provider });
    logEvent("WARN", "integration.degraded_enabled", "Archive degraded mode enabled", { trace_id: traceId, source: "archive" });
    return {
      available: false,
      provider,
      degradedReason: "Файловый архив временно недоступен (режим деградации). Показаны только метаданные привязок из PostgreSQL.",
      items: [],
    };
  }

  try {
    let items: ArchiveCatalogItem[];
    if (provider === "mock") {
      items = FALLBACK_CATALOG;
    } else {
      const indexPath = resolveSafePath(getArchiveRoot(), "archive-index.json");
      const raw = await fs.readFile(/*turbopackIgnore: true*/ indexPath, "utf8");
      items = JSON.parse(raw) as ArchiveCatalogItem[];
    }
    metrics.dependencyDurationSeconds.observe({ target: "archive" }, (performance.now() - start) / 1000);
    metrics.degradedModeActive.set({ source: "archive" }, 0);
    return { available: true, provider, items };
  } catch (error) {
    metrics.dependencyDurationSeconds.observe({ target: "archive" }, (performance.now() - start) / 1000);
    metrics.dependencyErrorsTotal.inc({ target: "archive", error_type: "io_error" });
    metrics.degradedModeActive.set({ source: "archive" }, 1);
    logEvent("ERROR", "integration.archive_error", "Failed to read file archive catalog", {
      trace_id: traceId,
      provider,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      available: false,
      provider,
      degradedReason: "Ошибка подключения к файловому архиву. Карточка дела работает в режиме деградации.",
      items: [],
    };
  }
}

export async function readArchiveDocument(
  externalId: string,
  traceId: string,
): Promise<{ available: boolean; found: boolean; item?: ArchiveCatalogItem; content: string; degradedReason?: string }> {
  const catalog = await listArchiveCatalog(traceId);
  if (!catalog.available) {
    return {
      available: false,
      found: false,
      content: "Оригинал документа временно недоступен: файловый архив не отвечает. Привязка и метаданные сохранены в PostgreSQL.",
      degradedReason: catalog.degradedReason,
    };
  }

  const item = catalog.items.find((entry) => entry.externalId === externalId);
  if (!item) {
    return {
      available: true,
      found: false,
      content: "Оригинал документа отсутствует в индексе файлового архива (возможен перенос или удаление файла в исходной системе).",
    };
  }

  if (catalog.provider === "mock") {
    return {
      available: true,
      found: true,
      item,
      content: `Учебный предпросмотр документа «${item.name}» (${item.externalId}, v${item.version}).\n\nОригинал хранится в файловом архиве (SSOT).`,
    };
  }

  const start = performance.now();
  try {
    const filePath = resolveSafePath(getArchiveRoot(), item.relativePath);
    const content = await fs.readFile(/*turbopackIgnore: true*/ filePath, "utf8");
    getMetrics().dependencyDurationSeconds.observe({ target: "archive" }, (performance.now() - start) / 1000);
    return { available: true, found: true, item, content };
  } catch (error) {
    getMetrics().dependencyErrorsTotal.inc({ target: "archive", error_type: "file_missing" });
    logEvent("WARN", "integration.archive_file_missing", "Archive document missing on disk", {
      trace_id: traceId,
      external_id: externalId,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      available: true,
      found: false,
      item,
      content: "Файл не найден на томе файлового архива, но запись привязки сохранена в карточке дела.",
    };
  }
}

export async function checkArchiveHealth(traceId: string): Promise<{ status: "up" | "degraded"; provider: string; detail: string }> {
  const catalog = await listArchiveCatalog(traceId);
  if (catalog.available) {
    return {
      status: "up",
      provider: catalog.provider,
      detail: `Подключён (${catalog.provider}), проиндексировано документов: ${catalog.items.length}`,
    };
  }
  return {
    status: "degraded",
    provider: catalog.provider,
    detail: catalog.degradedReason ?? "Архив недоступен",
  };
}
