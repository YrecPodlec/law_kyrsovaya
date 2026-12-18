import type { LegalCase } from "@/entities/legal-case";
import type { CaseDocument, CaseFolder } from "@/entities/case-document";
import type { AuthActor } from "@/shared/lib/rbac";
import { CasePageLayout } from "./case-page-layout";
import { DocumentsBrowser } from "@/widgets/documents-browser";
import { MaterialLinker, type LinkableItem } from "@/widgets/material-linker";
import { SourceNotice } from "@/shared/ui/source-notice";

export function CaseDocumentsPage({
  caseId,
  legalCase,
  actor,
  canEdit,
  documents,
  folders,
  unlinkedItems,
  threadCount,
  sourceAvailable,
  sourceProvider,
  degradedReason,
}: {
  caseId: string;
  legalCase: LegalCase;
  actor: AuthActor;
  canEdit: boolean;
  documents: CaseDocument[];
  folders: CaseFolder[];
  unlinkedItems: LinkableItem[];
  threadCount: number;
  sourceAvailable: boolean;
  sourceProvider: string;
  degradedReason?: string;
}) {
  return (
    <CasePageLayout
      legalCase={legalCase}
      section="documents"
      documentCount={documents.length}
      threadCount={threadCount}
      actor={actor}
    >
      <SourceNotice
        source="documents"
        caseNumber={legalCase.number}
        status={sourceAvailable ? "connected" : "degraded"}
        provider={sourceProvider}
        degradedReason={degradedReason}
      />
      <MaterialLinker
        caseId={caseId}
        type="document"
        items={unlinkedItems}
        canEdit={canEdit}
        sourceAvailable={sourceAvailable}
      />
      <DocumentsBrowser key={legalCase.number} documents={documents} folders={folders} />
    </CasePageLayout>
  );
}
