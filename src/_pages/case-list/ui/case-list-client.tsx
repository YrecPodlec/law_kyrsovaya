"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, BriefcaseBusiness, FileText, Mail, Plus, Search, ShieldAlert } from "lucide-react";
import { getCaseTimeline } from "@/entities/legal-case";
import { Panel } from "@/shared/ui/panel";
import { Badge } from "@/shared/ui/badge";
import { casePaths } from "@/shared/config/routes";
import { formatDate } from "@/shared/lib/date";
import { caseStatusTone } from "@/shared/lib/validation";
import type { CaseSummaryItem } from "@/shared/api/case-loader";
import type { AuthActor } from "@/shared/lib/rbac";
import styles from "./case-list-page.module.scss";

const STATUS_TABS = [
  { id: "ALL", label: "Все статусы" },
  { id: "IN_PROGRESS", label: "В работе" },
  { id: "ON_HOLD", label: "Приостановлено" },
  { id: "CLOSED", label: "Закрыто" },
] as const;

export function CaseListClient({ cases, actor }: { cases: CaseSummaryItem[]; actor: AuthActor }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [clientName, setClientName] = useState("");
  const [category, setCategory] = useState("Арбитражный спор");
  const [description, setDescription] = useState("");

  const search = query.trim().toLocaleLowerCase("ru");
  const filtered = cases.filter((item) => {
    const matchesStatus = statusFilter === "ALL" || item.statusCode === statusFilter;
    const matchesQuery =
      !search ||
      [item.number, item.title, item.client, item.lawyer, item.category].join(" ").toLocaleLowerCase("ru").includes(search);
    return matchesStatus && matchesQuery;
  });

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v1/cases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, clientName, category, description }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { detail?: string; title?: string } | null;
        setErrorMsg(err?.detail || err?.title || `Ошибка HTTP ${res.status}`);
        return;
      }
      setTitle("");
      setClientName("");
      setDescription("");
      setShowCreate(false);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className={styles.heading}>
        <div>
          <h1>Дела</h1>
          <p>Отображаются только дела, к которым у вашей учётной записи есть явное назначение (контроль BOLA).</p>
        </div>
        <div className={styles.headRight}>
          <Badge>Доступно дел: {cases.length}</Badge>
          {actor.role === "LAWYER" && (
            <button type="button" className={styles.createBtn} onClick={() => setShowCreate((v) => !v)}>
              <Plus size={16} aria-hidden="true" />
              <span>{showCreate ? "Скрыть форму" : "Новое дело"}</span>
            </button>
          )}
        </div>
      </div>

      {showCreate && actor.role === "LAWYER" && (
        <Panel className={styles.formPanel}>
          <h2>Регистрация нового дела (POST /api/v1/cases)</h2>
          <form onSubmit={handleCreate} className={styles.formGrid}>
            <label>
              <span>Название дела *</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: Взыскание задолженности по аренде" required minLength={3} maxLength={160} />
            </label>
            <label>
              <span>Клиент *</span>
              <input value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="ООО «Орион Логистика»" required minLength={2} />
            </label>
            <label>
              <span>Категория спора *</span>
              <input value={category} onChange={(e) => setCategory(e.target.value)} required minLength={2} />
            </label>
            <label className={styles.fullWidth}>
              <span>Фабула дела *</span>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="Краткое описание обстоятельств, требований и инстанции..." required minLength={10} />
            </label>
            {errorMsg && <p className={styles.formError} role="alert">{errorMsg}</p>}
            <div className={styles.formActions}>
              <button type="submit" className={styles.submitBtn} disabled={submitting}>
                {submitting ? "Сохранение..." : "Создать дело в PostgreSQL"}
              </button>
              <button type="button" className={styles.cancelBtn} onClick={() => setShowCreate(false)}>
                Отмена
              </button>
            </div>
          </form>
        </Panel>
      )}

      {actor.role === "ADMIN" && cases.length === 0 && (
        <Panel className={styles.adminNote}>
          <ShieldAlert size={20} aria-hidden="true" />
          <div>
            <strong>Принцип минимальных привилегий (PRAVO_ADMINS)</strong>
            <p>
              Администратор управляет учётными записями, ролями AD, аудитом и наблюдаемостью, но по умолчанию не видит
              содержимого юридических дел без явного назначения. Вы можете открыть{" "}
              <Link href="/admin">панель администрирования</Link> и при необходимости назначить себе временный доступ с
              фиксацией в журнале аудита.
            </p>
          </div>
        </Panel>
      )}

      {cases.length > 0 && (
        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по номеру, названию, клиенту или категории..."
              aria-label="Поиск по списку дел"
            />
          </div>
          <div className={styles.statusPills} role="group" aria-label="Фильтр по статусу">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={statusFilter === tab.id ? styles.pillActive : styles.pill}
                onClick={() => setStatusFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className={styles.list}>
        {filtered.map((legalCase) => {
          const { nextDeadline } = getCaseTimeline(legalCase);
          return (
            <Panel key={legalCase.number} className={styles.caseCard}>
              <div className={styles.meta}>
                <span>
                  <BriefcaseBusiness size={16} aria-hidden="true" />
                  {legalCase.number}
                </span>
                <div className={styles.badges}>
                  {!legalCase.canEdit && <Badge tone="neutral">Только чтение</Badge>}
                  <Badge tone={caseStatusTone(legalCase.statusCode)} dot>
                    {legalCase.status}
                  </Badge>
                </div>
              </div>
              <h2>
                <Link href={casePaths(legalCase.number).overview}>
                  {legalCase.title}
                  <ArrowUpRight size={20} aria-hidden="true" />
                </Link>
              </h2>
              <p className={styles.client}>
                {legalCase.client} · {legalCase.category}
              </p>
              <div className={styles.facts}>
                <div>
                  <span>Ответственный юрист</span>
                  <strong>{legalCase.lawyer}</strong>
                </div>
                <div>
                  <span>Ближайший срок</span>
                  <strong>{nextDeadline ? formatDate(nextDeadline.date) : "Нет предстоящих сроков"}</strong>
                </div>
                <div>
                  <span>Привязанные материалы (SSOT)</span>
                  <strong className={styles.counts}>
                    <span><FileText size={13} aria-hidden="true" /> {legalCase.documentCount} док.</span>
                    <span><Mail size={13} aria-hidden="true" /> {legalCase.threadCount} цеп.</span>
                  </strong>
                </div>
              </div>
            </Panel>
          );
        })}

        {cases.length > 0 && filtered.length === 0 && (
          <Panel className={styles.empty}>
            <p>По выбранному фильтру дела не найдены.</p>
            <button type="button" onClick={() => { setQuery(""); setStatusFilter("ALL"); }}>
              Сбросить фильтры
            </button>
          </Panel>
        )}
      </div>

      <p className={styles.note}>PostgreSQL 18 + Prisma 7 · Серверный контроль доступа по ролям AD и назначениям (BOLA)</p>
    </>
  );
}
