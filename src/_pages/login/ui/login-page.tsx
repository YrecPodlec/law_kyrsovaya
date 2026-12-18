import Link from "next/link";
import { AlertTriangle, KeyRound, Scale, ShieldCheck, UserCheck, UserX } from "lucide-react";
import { Badge } from "@/shared/ui/badge";
import { Panel } from "@/shared/ui/panel";
import { roleLabelRu, type AppUserRole } from "@/shared/lib/rbac";
import styles from "./login-page.module.scss";

export interface LoginDirectoryEntry {
  oidcSub: string;
  name: string;
  email: string;
  role: AppUserRole;
  adGroup: string;
  isActive: boolean;
  description: string;
}

export function LoginPage({
  employees,
  error,
  returnTo,
}: {
  employees: LoginDirectoryEntry[];
  error?: string;
  returnTo: string;
}) {
  return (
    <div className={styles.wrapper}>
      <div className={styles.card}>
        <header className={styles.header}>
          <div className={styles.brand}>
            <span className={styles.logo}>
              <Scale size={24} aria-hidden="true" />
            </span>
            <div>
              <h1>ПРАВО — Корпоративный вход (SSO)</h1>
              <p>OpenID Connect (Authorization Code + PKCE S256) · Маппинг групп Active Directory</p>
            </div>
          </div>
          <Badge tone="blue" dot>
            RS256 · Серверная сессия HttpOnly
          </Badge>
        </header>

        {error && (
          <div className={styles.errorBanner} role="alert">
            <AlertTriangle size={18} aria-hidden="true" />
            <div>
              <strong>Вход отклонён провайдером идентификации (IdP):</strong>{" "}
              {error === "account_disabled"
                ? "Учётная запись сотрудника заблокирована в корпоративном каталоге (процедура оффбординга). Обратитесь к администратору."
                : "Не удалось подтвердить учётную запись в каталоге AD."}
            </div>
          </div>
        )}

        <div className={styles.notice}>
          <ShieldCheck size={18} aria-hidden="true" />
          <p>
            Локальные пароли в CRM не хранятся. Выберите учебную учётную запись сотрудника из корпоративного каталога для
            прохождения полного цикла OIDC (<code>/auth/login → /api/idp/authorize → /auth/callback</code>) и проверки
            матрицы ролей (RBAC / защита от BOLA).
          </p>
        </div>

        <div className={styles.grid}>
          {employees.map((emp) => {
            const loginHref = `/auth/login?sub=${encodeURIComponent(emp.oidcSub)}&returnTo=${encodeURIComponent(returnTo)}`;
            const tone = emp.role === "ADMIN" ? "amber" : emp.role === "LAWYER" ? "blue" : "green";
            return (
              <Panel key={emp.oidcSub} className={`${styles.empCard} ${!emp.isActive ? styles.disabledCard : ""}`}>
                <div className={styles.empTop}>
                  <div>
                    <h2>{emp.name}</h2>
                    <span className={styles.email}>{emp.email}</span>
                  </div>
                  <Badge tone={emp.isActive ? tone : "neutral"} dot>
                    {emp.isActive ? roleLabelRu(emp.role) : "Заблокирован"}
                  </Badge>
                </div>
                <div className={styles.metaRow}>
                  <span>AD: {emp.adGroup}</span>
                  <span>sub: {emp.oidcSub}</span>
                </div>
                <p className={styles.desc}>{emp.description}</p>
                <div className={styles.actions}>
                  <a href={loginHref} className={emp.isActive ? styles.loginBtn : styles.loginBtnBlocked}>
                    {emp.isActive ? <UserCheck size={16} aria-hidden="true" /> : <UserX size={16} aria-hidden="true" />}
                    <span>{emp.isActive ? "Войти через IdP (OIDC)" : "Проверить отказ входа (оффбординг)"}</span>
                  </a>
                </div>
              </Panel>
            );
          })}
        </div>

        <footer className={styles.footer}>
          <span>
            <KeyRound size={14} aria-hidden="true" />
            Открытый ключ подписи: <Link href="/api/idp/jwks">/api/idp/jwks</Link> · Проверка готовности:{" "}
            <Link href="/api/health/ready">/api/health/ready</Link> · Метрики: <Link href="/api/metrics">/api/metrics</Link>
          </span>
        </footer>
      </div>
    </div>
  );
}
