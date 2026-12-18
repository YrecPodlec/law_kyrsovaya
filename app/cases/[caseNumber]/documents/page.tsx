import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getCurrentActor } from "@/shared/api/auth/session";
import { loadAccessibleCaseByNumber, loadCaseDocumentsWithAdapter } from "@/shared/api/case-loader";
import { extractTraceId } from "@/shared/api/observability/trace";
import { CaseDocumentsPage } from "@/_pages/case-details";

export const metadata = { title: "Документы дела" };

export default async function Page({ params }: PageProps<"/cases/[caseNumber]/documents">) {
  const { caseNumber } = await params;
  const actor = await getCurrentActor();
  if (!actor) {
    redirect(`/login?returnTo=${encodeURIComponent(`/cases/${caseNumber}/documents`)}`);
  }

  const bundle = await loadAccessibleCaseByNumber(actor, caseNumber);
  if (!bundle) notFound();

  const traceId = extractTraceId(await headers());
  const docData = await loadCaseDocumentsWithAdapter(bundle.caseId, bundle.legalCase.number, traceId);

  return (
    <CaseDocumentsPage
      caseId={bundle.caseId}
      legalCase={bundle.legalCase}
      actor={actor}
      canEdit={bundle.canEdit}
      documents={docData.documents}
      folders={docData.folders}
      unlinkedItems={docData.unlinkedArchiveItems.map((item) => ({
        id: item.externalId,
        label: item.name,
        meta: `${item.externalId} · ${item.format} · v${item.version}`,
      }))}
      threadCount={bundle.threadCount}
      sourceAvailable={docData.sourceAvailable}
      sourceProvider={docData.sourceProvider}
      degradedReason={docData.degradedReason}
    />
  );
}
