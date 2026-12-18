"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, RefreshCw } from "lucide-react";
import { Panel } from "@/shared/ui/panel";
import styles from "./material-linker.module.scss";

export interface LinkableItem {
  id: string;
  label: string;
  meta: string;
}

export function MaterialLinker({
  caseId,
  type,
  items,
  canEdit,
  sourceAvailable,
}: {
  caseId: string;
  type: "document" | "email";
  items: LinkableItem[];
  canEdit: boolean;
  sourceAvailable: boolean;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(items[0]?.id ?? "");
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!sourceAvailable) {
    return (
      <div className={styles.retryRow}>
        <button type="button" className={styles.retryBtn} onClick={() => router.refresh()}>
          <RefreshCw size={14} aria-hidden="true" />
          <span>Повторить опрос источника</span>
        </button>
      </div>
    );
  }

  if (!canEdit || items.length === 0) return null;

  async function handleLink() {
    const idToLink = selectedId || items[0]?.id;
    if (!idToLink) return;
    setLoading(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const payload =
        type === "document"
          ? { type: "document", externalId: idToLink }
          : { type: "email", externalMessageId: idToLink };

      const res = await fetch(`/api/v1/cases/${caseId}/materials`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setErrorMsg(err?.detail ?? `Ошибка HTTP ${res.status}`);
        return;
      }
      const data = (await res.json()) as { duplicated?: boolean };
      setStatusMsg(
        data.duplicated
          ? "Материал уже был привязан ранее (идемпотентность: дубликат не создан)."
          : "Привязка сохранена в PostgreSQL (SSOT) и зафиксирована в журнале аудита.",
      );
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <Panel className={styles.linker}>
      <div className={styles.row}>
        <div className={styles.info}>
          <strong>
            {type === "document" ? "Ручная привязка файла из корпоративного архива" : "Ручная привязка входящего письма из почтового сервера"}
          </strong>
          <p>
            {type === "document"
              ? "Выберите непривязанный файл из архивного индекса — в PostgreSQL сохранится ссылка на внешний ID (оригинал остаётся в архиве)."
              : "Выберите входящее письмо из корпоративного ящика (Mailpit / IMAP) для привязки к карточке дела."}
          </p>
        </div>
        <div className={styles.controls}>
          <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)} aria-label="Выбор материала для привязки">
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label} ({item.meta})
              </option>
            ))}
          </select>
          <button type="button" className={styles.linkBtn} onClick={handleLink} disabled={loading}>
            <Link2 size={15} aria-hidden="true" />
            <span>{loading ? "Привязка..." : "Привязать к делу"}</span>
          </button>
        </div>
      </div>
      {statusMsg && <p className={styles.ok} role="status">{statusMsg}</p>}
      {errorMsg && <p className={styles.err} role="alert">{errorMsg}</p>}
    </Panel>
  );
}
