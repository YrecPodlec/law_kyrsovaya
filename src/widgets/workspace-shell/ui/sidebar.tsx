import Link from "next/link";
import { BriefcaseBusiness, GraduationCap, Scale, ShieldCheck } from "lucide-react";
import type { AuthActor } from "@/shared/lib/rbac";
import styles from "./sidebar.module.scss";

export function Sidebar({
  isCaseList,
  isAdmin = false,
  actor,
}: {
  isCaseList: boolean;
  isAdmin?: boolean;
  actor?: AuthActor | null;
}) {
  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <span className={styles.logo}>
          <Scale size={23} aria-hidden="true" />
        </span>
        <span>
          <strong>ПРАВО</strong>
          <small>Юридическая CRM</small>
        </span>
      </div>
      <p className={styles.caption}>Рабочее пространство</p>
      <nav className={styles.navigation} aria-label="Главная навигация">
        <Link className={isCaseList && !isAdmin ? styles.primary : undefined} href="/cases" aria-current={isCaseList && !isAdmin ? "page" : undefined}>
          <BriefcaseBusiness size={18} aria-hidden="true" />
          <span>Дела</span>
        </Link>
        {actor?.role === "ADMIN" && (
          <Link className={isAdmin ? styles.primary : undefined} href="/admin" aria-current={isAdmin ? "page" : undefined}>
            <ShieldCheck size={18} aria-hidden="true" />
            <span>Администрирование</span>
          </Link>
        )}
      </nav>
      <div className={styles.education}>
        <GraduationCap size={21} aria-hidden="true" />
        <strong>Контур «ПРАВО»</strong>
        <p>SSOT в PostgreSQL, серверные адаптеры архива и почты, OIDC + RBAC.</p>
        <span>{actor ? `Группа: ${actor.adGroup}` : "Учебный стенд"}</span>
      </div>
    </aside>
  );
}
