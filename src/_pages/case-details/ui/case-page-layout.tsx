import type { ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import type { LegalCase } from "@/entities/legal-case";
import type { AuthActor } from "@/shared/lib/rbac";
import { WorkspaceShell } from "@/widgets/workspace-shell";
import { CaseNavigation, type CaseSection } from "@/widgets/case-navigation";
import { formatDate } from "@/shared/lib/date";
import styles from "./case-details-page.module.scss";

export function CasePageLayout({
  legalCase,
  section,
  documentCount,
  threadCount,
  actor,
  children,
}: {
  legalCase: LegalCase;
  section: CaseSection;
  documentCount: number;
  threadCount: number;
  actor: AuthActor;
  children: ReactNode;
}) {
  const labels = { overview: "Обзор", documents: "Документы", mail: "Почта" };
  return (
    <WorkspaceShell caseNumber={legalCase.number} section={labels[section]} actor={actor}>
      <CaseNavigation legalCase={legalCase} section={section} documentCount={documentCount} threadCount={threadCount} />
      {children}
      <footer className={styles.footer}>
        <span>
          <CircleHelp size={13} aria-hidden="true" />
          PostgreSQL (SSOT) + серверные адаптеры архива и почты
        </span>
        <span>
          Состояние на <time dateTime={legalCase.asOf}>{formatDate(legalCase.asOf)}</time>
        </span>
      </footer>
    </WorkspaceShell>
  );
}
