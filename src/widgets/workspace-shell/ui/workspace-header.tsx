import Link from "next/link";
import { ChevronRight, LogOut } from "lucide-react";
import { casePaths } from "@/shared/config/routes";
import { roleLabelRu, type AuthActor } from "@/shared/lib/rbac";
import styles from "./workspace-header.module.scss";

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function WorkspaceHeader({
  caseNumber,
  section,
  actor,
  isAdmin = false,
}: {
  caseNumber?: string;
  section?: string;
  actor?: AuthActor | null;
  isAdmin?: boolean;
}) {
  return (
    <header className={styles.header}>
      <nav className={styles.breadcrumb} aria-label="Хлебные крошки">
        <span>Рабочее пространство</span>
        <ChevronRight size={13} aria-hidden="true" />
        {isAdmin ? (
          <span aria-current="page">Администрирование и наблюдаемость</span>
        ) : caseNumber ? (
          <>
            <Link href="/cases">Дела</Link>
            <ChevronRight size={13} aria-hidden="true" />
            {section === "Обзор" ? (
              <span aria-current="page">{caseNumber}</span>
            ) : (
              <>
                <Link href={casePaths(caseNumber).overview}>{caseNumber}</Link>
                <ChevronRight size={13} aria-hidden="true" />
                <span aria-current="page">{section}</span>
              </>
            )}
          </>
        ) : (
          <span aria-current="page">Дела</span>
        )}
      </nav>
      <div className={styles.account}>
        {actor ? (
          <>
            <span className={styles.avatar} aria-hidden="true">
              {initialsOf(actor.name)}
            </span>
            <div>
              <strong>{actor.name}</strong>
              <span>
                {roleLabelRu(actor.role)} · {actor.adGroup}
              </span>
            </div>
            <form action="/auth/logout" method="POST">
              <button type="submit" className={styles.logoutBtn} title="Выйти и отозвать сессию">
                <LogOut size={15} aria-hidden="true" />
                <span>Выйти</span>
              </button>
            </form>
          </>
        ) : (
          <>
            <span className={styles.avatar} aria-hidden="true">
              Д
            </span>
            <div>
              <strong>Демонстрационная среда</strong>
              <span>Учебные данные</span>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
