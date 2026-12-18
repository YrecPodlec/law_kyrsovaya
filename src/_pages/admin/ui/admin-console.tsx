"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  FolderArchive,
  Mail,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserMinus,
  Users,
} from "lucide-react";
import { Panel } from "@/shared/ui/panel";
import { Badge } from "@/shared/ui/badge";
import { roleLabelRu, type AppUserRole } from "@/shared/lib/rbac";
import styles from "./admin-console.module.scss";

export interface AdminInitialData {
  users: Array<{
    id: string;
    oidcSub: string;
    name: string;
    email: string;
    role: AppUserRole;
    adGroup: string;
    isActive: boolean;
    activeSessions: number;
  }>;
  cases: Array<{
    id: string;
    number: string;
    title: string;
    status: string;
    clientName: string;
    ownerId: string;
    ownerName: string;
    members: Array<{ lawyerId: string; name: string; role: string; access: string }>;
  }>;
  auditLogs: Array<{
    id: string;
    ts: string;
    traceId: string;
    actorSub: string | null;
    actorRole: string | null;
    event: string;
    outcome: "ALLOWED" | "DENIED" | "ERROR";
    resourceType: string | null;
    resourceId: string | null;
    route: string | null;
    detail: string | null;
  }>;
  outages: { mailOutage: boolean; archiveOutage: boolean };
  health: {
    database: { status: string };
    archive: { status: "up" | "degraded"; provider: string; detail: string };
    mail: { status: "up" | "degraded"; provider: string; detail: string };
  };
  metrics: {
    totalRequests: number;
    errors5xx: number;
    authDenied: number;
    mailDegraded: boolean;
    archiveDegraded: boolean;
    dependencyErrors: Record<string, number>;
  };
}

export function AdminConsole({ initial, currentAdminId }: { initial: AdminInitialData; currentAdminId: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<"users" | "audit" | "ops">("ops");
  const [auditFilter, setAuditFilter] = useState<"ALL" | "ALLOWED" | "DENIED">("ALL");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [assignCaseId, setAssignCaseId] = useState(initial.cases[0]?.id ?? "");
  const [assignUserId, setAssignUserId] = useState(initial.users[0]?.id ?? "");
  const [assignAccess, setAssignAccess] = useState<"VIEWER" | "EDITOR">("VIEWER");

  const [mailSubject, setMailSubject] = useState("Новое определение суда по делу CASE-001");
  const [mailBody, setMailBody] = useState("Канцелярия уведомляет о приобщении акта сверки к материалам дела. Заседание 19.11.2026 без изменений.");

  async function runAction(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setNotice(null);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Неизвестная ошибка");
    } finally {
      setBusy(null);
    }
  }

  async function toggleUserActive(userId: string, nextActive: boolean) {
    await runAction(`user-${userId}`, async () => {
      const res = await fetch(`/api/v1/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const json = (await res.json()) as { detail?: string; revokedSessions?: number; oidcSub?: string };
      if (!res.ok) throw new Error(json.detail ?? `HTTP ${res.status}`);
      setNotice(
        nextActive
          ? `Учётная запись ${json.oidcSub} восстановлена в каталоге.`
          : `Оффбординг выполнен: ${json.oidcSub} заблокирован, отозвано активных сессий: ${json.revokedSessions ?? 0}.`,
      );
    });
  }

  async function changeUserRole(userId: string, role: AppUserRole) {
    await runAction(`role-${userId}`, async () => {
      const res = await fetch(`/api/v1/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const json = (await res.json()) as { detail?: string; adGroup?: string };
      if (!res.ok) throw new Error(json.detail ?? `HTTP ${res.status}`);
      setNotice(`Роль обновлена (${json.adGroup}) и зафиксирована в журнале аудита.`);
    });
  }

  async function handleAssign(e: FormEvent) {
    e.preventDefault();
    await runAction("assign", async () => {
      const res = await fetch("/api/v1/admin/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseId: assignCaseId, lawyerId: assignUserId, access: assignAccess }),
      });
      const json = (await res.json()) as { detail?: string };
      if (!res.ok) throw new Error(json.detail ?? `HTTP ${res.status}`);
      setNotice("Назначение доступа на дело сохранено в PostgreSQL и записано в аудит.");
    });
  }

  async function revokeAssignment(caseId: string, lawyerId: string) {
    await runAction(`revoke-${caseId}-${lawyerId}`, async () => {
      const res = await fetch("/api/v1/admin/assignments", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseId, lawyerId }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setNotice("Доступ сотрудника к делу отозван.");
    });
  }

  async function toggleOutage(target: "mail_outage" | "archive_outage", enabled: boolean) {
    await runAction(`outage-${target}`, async () => {
      const res = await fetch("/api/v1/admin/outage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle", target, enabled }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setNotice(
        enabled
          ? `Имитация отказа (${target}) включена — метрика pravo_degraded_mode_active = 1.`
          : `Источник (${target}) возвращён в штатный режим — pravo_degraded_mode_active = 0.`,
      );
    });
  }

  async function handleSendTestMail(e: FormEvent) {
    e.preventDefault();
    await runAction("send-mail", async () => {
      const res = await fetch("/api/v1/admin/outage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_test_email", subject: mailSubject, body: mailBody, category: "court" }),
      });
      const json = (await res.json()) as { detail?: string; messageId?: string };
      if (!res.ok) throw new Error(json.detail ?? `HTTP ${res.status}`);
      setNotice(`Письмо отправлено по SMTP в Mailpit (${json.messageId}). Теперь его можно привязать в разделе «Почта» любого дела!`);
    });
  }

  async function handleSeedMailpit() {
    await runAction("seed-mailpit", async () => {
      const res = await fetch("/api/v1/admin/outage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "seed_mailpit" }),
      });
      const json = (await res.json()) as { count?: number; skipped?: boolean; detail?: string };
      if (!res.ok) throw new Error(json.detail ?? `HTTP ${res.status}`);
      setNotice(
        json.skipped
          ? `В Mailpit уже загружено писем: ${json.count}.`
          : `Успешно отправлено ${json.count} учебных писем по SMTP в Mailpit.`,
      );
    });
  }

  const filteredLogs = initial.auditLogs.filter((l) => auditFilter === "ALL" || l.outcome === auditFilter);

  return (
    <div className={styles.wrap}>
      <div className={styles.top}>
        <div>
          <h1>Панель администрирования и наблюдаемости</h1>
          <p>Управление ролями AD, оффбординг, журнал аудита безопасности, живые метрики Prometheus и симуляция сбоев адаптеров.</p>
        </div>
        <button type="button" className={styles.refreshBtn} onClick={() => router.refresh()}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>Обновить данные</span>
        </button>
      </div>

      <div className={styles.tabs} role="tablist" aria-label="Разделы администрирования">
        <button type="button" role="tab" aria-selected={tab === "ops"} className={tab === "ops" ? styles.tabActive : styles.tab} onClick={() => setTab("ops")}>
          <Activity size={16} aria-hidden="true" />
          <span>Наблюдаемость и стенд</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === "users"} className={tab === "users" ? styles.tabActive : styles.tab} onClick={() => setTab("users")}>
          <Users size={16} aria-hidden="true" />
          <span>Сотрудники, AD и оффбординг</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === "audit"} className={tab === "audit" ? styles.tabActive : styles.tab} onClick={() => setTab("audit")}>
          <ShieldCheck size={16} aria-hidden="true" />
          <span>Журнал аудита ({initial.auditLogs.length})</span>
        </button>
      </div>

      {notice && <div className={styles.notice} role="status">{notice}</div>}
      {error && <div className={styles.error} role="alert">{error}</div>}

      {tab === "ops" && (
        <div className={styles.sectionStack}>
          <div className={styles.kpiGrid}>
            <Panel className={styles.kpiCard}>
              <span>HTTP-запросы (Prometheus)</span>
              <strong>{initial.metrics.totalRequests}</strong>
              <small>pravo_http_requests_total</small>
            </Panel>
            <Panel className={styles.kpiCard}>
              <span>Ошибки сервера (5xx)</span>
              <strong>{initial.metrics.errors5xx}</strong>
              <small>SLO: &lt; 0,5% · pravo_http_errors_5xx_total</small>
            </Panel>
            <Panel className={styles.kpiCard}>
              <span>Отказы доступа (401/403/BOLA)</span>
              <strong>{initial.metrics.authDenied}</strong>
              <small>pravo_auth_access_denied_total</small>
            </Panel>
            <Panel className={styles.kpiCard}>
              <span>Режим деградации</span>
              <strong>{initial.outages.mailOutage || initial.outages.archiveOutage ? "АКТИВЕН" : "ШТАТНО"}</strong>
              <small>pravo_degraded_mode_active</small>
            </Panel>
          </div>

          <div className={styles.twoCol}>
            <Panel className={styles.box}>
              <h2>Состояние зависимостей и имитация отказов</h2>
              <div className={styles.depList}>
                <div className={styles.depRow}>
                  <div>
                    <strong className={styles.depTitle}><Database size={16} aria-hidden="true" /> PostgreSQL 18 (Prisma 7)</strong>
                    <p>Единый источник истины (SSOT) для карточек, таймлайнов, привязок и аудита.</p>
                  </div>
                  <Badge tone="green" dot>UP</Badge>
                </div>

                <div className={styles.depRow}>
                  <div>
                    <strong className={styles.depTitle}><FolderArchive size={16} aria-hidden="true" /> Файловый архив ({initial.health.archive.provider})</strong>
                    <p>{initial.health.archive.detail}</p>
                  </div>
                  <div className={styles.depControls}>
                    <Badge tone={initial.health.archive.status === "up" ? "green" : "amber"} dot>
                      {initial.health.archive.status === "up" ? "UP" : "DEGRADED"}
                    </Badge>
                    <button
                      type="button"
                      disabled={busy === "outage-archive_outage"}
                      className={initial.outages.archiveOutage ? styles.btnRestore : styles.btnDanger}
                      onClick={() => toggleOutage("archive_outage", !initial.outages.archiveOutage)}
                    >
                      {initial.outages.archiveOutage ? "Восстановить архив" : "Имитировать отказ"}
                    </button>
                  </div>
                </div>

                <div className={styles.depRow}>
                  <div>
                    <strong className={styles.depTitle}><Mail size={16} aria-hidden="true" /> Почтовый адаптер ({initial.health.mail.provider})</strong>
                    <p>{initial.health.mail.detail}</p>
                  </div>
                  <div className={styles.depControls}>
                    <Badge tone={initial.health.mail.status === "up" ? "green" : "amber"} dot>
                      {initial.health.mail.status === "up" ? "UP" : "DEGRADED"}
                    </Badge>
                    <button
                      type="button"
                      disabled={busy === "outage-mail_outage"}
                      className={initial.outages.mailOutage ? styles.btnRestore : styles.btnDanger}
                      onClick={() => toggleOutage("mail_outage", !initial.outages.mailOutage)}
                    >
                      {initial.outages.mailOutage ? "Восстановить почту" : "Имитировать отказ"}
                    </button>
                  </div>
                </div>
              </div>

              <div className={styles.extLinks}>
                <a href="/api/health/live" target="_blank" rel="noreferrer">/api/health/live <ExternalLink size={12} /></a>
                <a href="/api/health/ready" target="_blank" rel="noreferrer">/api/health/ready <ExternalLink size={12} /></a>
                <a href="/api/metrics" target="_blank" rel="noreferrer">/api/metrics (Prometheus) <ExternalLink size={12} /></a>
                {initial.health.mail.provider === "mailpit" && (
                  <>
                    <a href="http://localhost:9090" target="_blank" rel="noreferrer">Prometheus UI (:9090) <ExternalLink size={12} /></a>
                    <a href="http://localhost:3001" target="_blank" rel="noreferrer">Grafana Dashboard (:3001) <ExternalLink size={12} /></a>
                    <a href="http://localhost:8025" target="_blank" rel="noreferrer">Mailpit Почта (:8025) <ExternalLink size={12} /></a>
                  </>
                )}
              </div>
            </Panel>

            <Panel className={styles.box}>
              <h2>
                {initial.health.mail.provider === "mailpit"
                  ? "Живая проверка почтового адаптера (SMTP → Mailpit)"
                  : "Живая проверка почтового адаптера (входящее письмо)"}
              </h2>
              <p className={styles.sub}>
                {initial.health.mail.provider === "mailpit"
                  ? "Отправьте настоящее письмо на локальный корпоративный почтовый сервер Mailpit по протоколу SMTP. После доставки оно мгновенно появится в адаптере «ПРАВО» для ручной привязки к делу."
                  : "Отправьте тестовое входящее письмо в почтовый адаптер «ПРАВО». Оно мгновенно сохранится и появится у юриста в списке доступных писем для ручной привязки (SSOT) к карточке дела."}
              </p>
              <form onSubmit={handleSendTestMail} className={styles.mailForm}>
                <label>
                  <span>Тема входящего письма</span>
                  <input value={mailSubject} onChange={(e) => setMailSubject(e.target.value)} required minLength={3} />
                </label>
                <label>
                  <span>Текст письма (plain text, XSS-безопасный)</span>
                  <textarea value={mailBody} onChange={(e) => setMailBody(e.target.value)} rows={3} required minLength={5} />
                </label>
                <div className={styles.mailBtns}>
                  <button type="submit" className={styles.btnPrimary} disabled={busy === "send-mail"}>
                    <Send size={14} aria-hidden="true" />
                    <span>
                      {busy === "send-mail"
                        ? "Отправка..."
                        : initial.health.mail.provider === "mailpit"
                          ? "Отправить письмо в Mailpit"
                          : "Отправить входящее письмо"}
                    </span>
                  </button>
                  {initial.health.mail.provider === "mailpit" && (
                    <button type="button" className={styles.btnSecondary} disabled={busy === "seed-mailpit"} onClick={handleSeedMailpit}>
                      Заполнить Mailpit базовыми письмами
                    </button>
                  )}
                </div>
              </form>
            </Panel>
          </div>
        </div>
      )}

      {tab === "users" && (
        <div className={styles.sectionStack}>
          <Panel className={styles.box}>
            <h2>Корпоративные сотрудники (Active Directory → RBAC) и оффбординг</h2>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Сотрудник</th>
                    <th>OIDC sub</th>
                    <th>Роль / группа AD</th>
                    <th>Активные сессии</th>
                    <th>Статус</th>
                    <th>Действие (оффбординг)</th>
                  </tr>
                </thead>
                <tbody>
                  {initial.users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.name}</strong>
                        <div className={styles.muted}>{u.email}</div>
                      </td>
                      <td><code>{u.oidcSub}</code></td>
                      <td>
                        <select
                          aria-label={`Роль ${u.name}`}
                          value={u.role}
                          disabled={busy === `role-${u.id}` || u.id === currentAdminId}
                          onChange={(e) => changeUserRole(u.id, e.target.value as AppUserRole)}
                        >
                          <option value="LAWYER">Юрист (PRAVO_LAWYERS)</option>
                          <option value="ASSISTANT">Помощник (PRAVO_ASSISTANTS)</option>
                          <option value="ADMIN">Администратор (PRAVO_ADMINS)</option>
                        </select>
                      </td>
                      <td><strong>{u.activeSessions}</strong></td>
                      <td>
                        <Badge tone={u.isActive ? "green" : "neutral"} dot>
                          {u.isActive ? "Активен" : "Заблокирован"}
                        </Badge>
                      </td>
                      <td>
                        {u.id === currentAdminId ? (
                          <span className={styles.muted}>Текущая сессия</span>
                        ) : u.isActive ? (
                          <button
                            type="button"
                            className={styles.btnDanger}
                            disabled={busy === `user-${u.id}`}
                            onClick={() => toggleUserActive(u.id, false)}
                          >
                            <UserMinus size={14} aria-hidden="true" />
                            <span>Заблокировать и отозвать</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={styles.btnRestore}
                            disabled={busy === `user-${u.id}`}
                            onClick={() => toggleUserActive(u.id, true)}
                          >
                            <UserCheck size={14} aria-hidden="true" />
                            <span>Восстановить</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel className={styles.box}>
            <h2>Назначения сотрудников на дела (объектная авторизация / BOLA)</h2>
            <form onSubmit={handleAssign} className={styles.assignForm}>
              <select value={assignCaseId} onChange={(e) => setAssignCaseId(e.target.value)} aria-label="Дело">
                {initial.cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.number} — {c.title}
                  </option>
                ))}
              </select>
              <select value={assignUserId} onChange={(e) => setAssignUserId(e.target.value)} aria-label="Сотрудник">
                {initial.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({roleLabelRu(u.role)})
                  </option>
                ))}
              </select>
              <select value={assignAccess} onChange={(e) => setAssignAccess(e.target.value as "VIEWER" | "EDITOR")} aria-label="Право доступа">
                <option value="VIEWER">VIEWER (чтение)</option>
                <option value="EDITOR">EDITOR (редактирование)</option>
              </select>
              <button type="submit" className={styles.btnPrimary} disabled={busy === "assign"}>
                Назначить доступ
              </button>
            </form>

            <div className={styles.caseAssignList}>
              {initial.cases.map((c) => (
                <div key={c.id} className={styles.assignCard}>
                  <div className={styles.assignHead}>
                    <strong>{c.number} · {c.title}</strong>
                    <span className={styles.muted}>{c.clientName}</span>
                  </div>
                  <div className={styles.memberChips}>
                    {c.members.map((m) => (
                      <span key={m.lawyerId} className={styles.chip}>
                        {m.name} <em>({m.access})</em>
                        {m.access !== "OWNER" && (
                          <button
                            type="button"
                            title="Отозвать доступ"
                            onClick={() => revokeAssignment(c.id, m.lawyerId)}
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}

      {tab === "audit" && (
        <Panel className={styles.box}>
          <div className={styles.auditHead}>
            <div>
              <h2>Журнал аудита безопасности (без ПДн, токенов и содержимого писем)</h2>
              <p className={styles.sub}>Каждое событие содержит сквозной trace_id для корреляции с JSON-логами контейнера и OpenTelemetry.</p>
            </div>
            <div className={styles.auditFilters}>
              {(["ALL", "ALLOWED", "DENIED"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={auditFilter === f ? styles.tabActive : styles.tab}
                  onClick={() => setAuditFilter(f)}
                >
                  {f === "ALL" ? "Все" : f === "ALLOWED" ? "Разрешено" : "Отказы (401/403/BOLA)"}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Время (UTC)</th>
                  <th>Событие</th>
                  <th>Результат</th>
                  <th>Субъект / роль</th>
                  <th>Ресурс и детали</th>
                  <th>trace_id</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((log) => (
                  <tr key={log.id}>
                    <td><code>{log.ts.replace("T", " ").slice(0, 19)}</code></td>
                    <td><code>{log.event}</code></td>
                    <td>
                      <Badge tone={log.outcome === "ALLOWED" ? "green" : log.outcome === "DENIED" ? "amber" : "neutral"} dot>
                        {log.outcome === "ALLOWED" ? (
                          <CheckCircle2 size={11} aria-hidden="true" />
                        ) : (
                          <AlertTriangle size={11} aria-hidden="true" />
                        )}{" "}
                        {log.outcome}
                      </Badge>
                    </td>
                    <td>
                      <code>{log.actorSub ?? "anonymous"}</code>
                      <div className={styles.muted}>{log.actorRole ?? "—"}</div>
                    </td>
                    <td>
                      <div>{log.detail ?? "—"}</div>
                      {log.resourceId && <div className={styles.muted}>{log.resourceType}: {log.resourceId}</div>}
                    </td>
                    <td><code className={styles.trace}>{log.traceId.slice(0, 12)}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}

export function AdminForbidden() {
  return (
    <Panel className={styles.forbidden}>
      <ShieldAlert size={36} aria-hidden="true" />
      <h1>403 — Доступ к разделу администрирования запрещён</h1>
      <p>
        Раздел управления учётными записями, аудитом и наблюдаемостью доступен только сотрудникам из группы Active
        Directory <code>PRAVO_ADMINS</code>. Попытка доступа зафиксирована в журнале аудита.
      </p>
    </Panel>
  );
}
