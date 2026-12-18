"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, Check, Lock } from "lucide-react";
import { Panel } from "@/shared/ui/panel";
import styles from "./case-actions.module.scss";

export function CaseActions({
  caseId,
  statusCode,
  canEdit,
}: {
  caseId: string;
  statusCode: "IN_PROGRESS" | "ON_HOLD" | "CLOSED";
  canEdit: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(statusCode);
  const [savingStatus, setSavingStatus] = useState(false);
  const [showEventForm, setShowEventForm] = useState(false);
  const [eventKind, setEventKind] = useState<"DEADLINE" | "HEARING" | "OPENED">("DEADLINE");
  const [eventDate, setEventDate] = useState("2026-11-28");
  const [eventTitle, setEventTitle] = useState("");
  const [eventDesc, setEventDesc] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!canEdit) {
    return (
      <div className={styles.readOnlyBar}>
        <Lock size={15} aria-hidden="true" />
        <span>Режим просмотра (RBAC): изменение статуса дела и добавление сроков доступны только ответственному юристу.</span>
      </div>
    );
  }

  async function handleStatusChange(next: "IN_PROGRESS" | "ON_HOLD" | "CLOSED") {
    setSavingStatus(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/cases/${caseId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string } | null;
        setError(err?.detail ?? `Ошибка HTTP ${res.status}`);
        return;
      }
      setStatus(next);
      setFeedback("Статус дела обновлён в PostgreSQL и записан в журнал аудита.");
      router.refresh();
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleAddEvent(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    const res = await fetch(`/api/v1/cases/${caseId}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: eventKind,
        date: eventDate,
        title: eventTitle,
        description: eventDesc,
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { detail?: string } | null;
      setError(err?.detail ?? `Ошибка HTTP ${res.status}`);
      return;
    }
    setEventTitle("");
    setEventDesc("");
    setShowEventForm(false);
    setFeedback("Событие добавлено в таймлайн дела.");
    router.refresh();
  }

  return (
    <Panel className={styles.bar}>
      <div className={styles.row}>
        <div className={styles.statusGroup}>
          <span className={styles.label}>Статус дела (PATCH /api/v1/cases):</span>
          {(
            [
              ["IN_PROGRESS", "В работе"],
              ["ON_HOLD", "Приостановлено"],
              ["CLOSED", "Закрыто"],
            ] as const
          ).map(([code, label]) => (
            <button
              key={code}
              type="button"
              disabled={savingStatus || status === code}
              className={status === code ? styles.statusActive : styles.statusBtn}
              onClick={() => handleStatusChange(code)}
            >
              {status === code && <Check size={13} aria-hidden="true" />}
              {label}
            </button>
          ))}
        </div>

        <button type="button" className={styles.eventBtn} onClick={() => setShowEventForm((v) => !v)}>
          <CalendarPlus size={15} aria-hidden="true" />
          <span>{showEventForm ? "Скрыть форму события" : "Добавить срок / событие"}</span>
        </button>
      </div>

      {feedback && <p className={styles.okMsg} role="status">{feedback}</p>}
      {error && <p className={styles.errMsg} role="alert">{error}</p>}

      {showEventForm && (
        <form onSubmit={handleAddEvent} className={styles.eventForm}>
          <label>
            <span>Тип события</span>
            <select value={eventKind} onChange={(e) => setEventKind(e.target.value as "DEADLINE" | "HEARING" | "OPENED")}>
              <option value="DEADLINE">Процессуальный срок</option>
              <option value="HEARING">Судебное заседание</option>
              <option value="OPENED">Этап / фиксация</option>
            </select>
          </label>
          <label>
            <span>Дата (YYYY-MM-DD)</span>
            <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} required />
          </label>
          <label>
            <span>Заголовок события</span>
            <input value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} placeholder="Например: Подача ходатайства об истребовании" required minLength={3} />
          </label>
          <label className={styles.full}>
            <span>Описание</span>
            <input value={eventDesc} onChange={(e) => setEventDesc(e.target.value)} placeholder="Краткое содержание процессуального действия" required minLength={5} />
          </label>
          <div className={styles.formBtns}>
            <button type="submit" className={styles.saveBtn}>Сохранить в таймлайн</button>
            <button type="button" className={styles.cancelBtn} onClick={() => setShowEventForm(false)}>Отмена</button>
          </div>
        </form>
      )}
    </Panel>
  );
}
