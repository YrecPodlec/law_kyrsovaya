import type { LegalCase } from "@/entities/legal-case";
import type { EmailThread } from "@/entities/email-thread";
import type { AuthActor } from "@/shared/lib/rbac";
import { CasePageLayout } from "./case-page-layout";
import { MailBrowser } from "@/widgets/mail-browser";
import { MaterialLinker, type LinkableItem } from "@/widgets/material-linker";
import { SourceNotice } from "@/shared/ui/source-notice";

export function CaseMailPage({
  caseId,
  legalCase,
  actor,
  canEdit,
  threads,
  unlinkedItems,
  documentCount,
  sourceAvailable,
  sourceProvider,
  degradedReason,
}: {
  caseId: string;
  legalCase: LegalCase;
  actor: AuthActor;
  canEdit: boolean;
  threads: EmailThread[];
  unlinkedItems: LinkableItem[];
  documentCount: number;
  sourceAvailable: boolean;
  sourceProvider: string;
  degradedReason?: string;
}) {
  return (
    <CasePageLayout
      legalCase={legalCase}
      section="mail"
      documentCount={documentCount}
      threadCount={threads.length}
      actor={actor}
    >
      <SourceNotice
        source="mail"
        caseNumber={legalCase.number}
        status={sourceAvailable ? "connected" : "degraded"}
        provider={sourceProvider}
        degradedReason={degradedReason}
      />
      <MaterialLinker
        caseId={caseId}
        type="email"
        items={unlinkedItems}
        canEdit={canEdit}
        sourceAvailable={sourceAvailable}
      />
      <MailBrowser key={legalCase.number} threads={threads} />
    </CasePageLayout>
  );
}
