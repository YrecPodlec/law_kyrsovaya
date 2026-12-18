import type { ReactNode } from "react";
import type { AuthActor } from "@/shared/lib/rbac";
import { Sidebar } from "./sidebar";
import { WorkspaceHeader } from "./workspace-header";
import styles from "./workspace-shell.module.scss";

export function WorkspaceShell({
  children,
  caseNumber,
  section,
  actor,
  isAdmin = false,
}: {
  children: ReactNode;
  caseNumber?: string;
  section?: string;
  actor?: AuthActor | null;
  isAdmin?: boolean;
}) {
  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#main-content">
        Перейти к содержимому
      </a>
      <Sidebar isCaseList={!caseNumber} isAdmin={isAdmin} actor={actor} />
      <div className={styles.workspace}>
        <WorkspaceHeader caseNumber={caseNumber} section={section} actor={actor} isAdmin={isAdmin} />
        <main className={styles.main} id="main-content">
          {children}
        </main>
      </div>
    </div>
  );
}
