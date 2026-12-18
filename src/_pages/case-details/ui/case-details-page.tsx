import { CaseActions, CaseOverview } from "@/widgets/case-overview";
import { CaseTimeline } from "@/widgets/case-timeline";
import type { LegalCase } from "@/entities/legal-case";
import type { AuthActor } from "@/shared/lib/rbac";
import { CasePageLayout } from "./case-page-layout";
import styles from "./case-details-page.module.scss";

export function CaseDetailsPage({
  caseId,
  statusCode,
  canEdit,
  documentCount,
  threadCount,
  legalCase,
  actor,
}: {
  caseId: string;
  statusCode: "IN_PROGRESS" | "ON_HOLD" | "CLOSED";
  canEdit: boolean;
  documentCount: number;
  threadCount: number;
  legalCase: LegalCase;
  actor: AuthActor;
}) {
  return (
    <CasePageLayout
      legalCase={legalCase}
      section="overview"
      documentCount={documentCount}
      threadCount={threadCount}
      actor={actor}
    >
      <CaseActions caseId={caseId} statusCode={statusCode} canEdit={canEdit} />
      <CaseOverview legalCase={legalCase} />
      <div className={styles.timeline}>
        <CaseTimeline legalCase={legalCase} />
      </div>
    </CasePageLayout>
  );
}
