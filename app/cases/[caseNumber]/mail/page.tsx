import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getCurrentActor } from "@/shared/api/auth/session";
import { loadAccessibleCaseByNumber, loadCaseMailWithAdapter } from "@/shared/api/case-loader";
import { extractTraceId } from "@/shared/api/observability/trace";
import { CaseMailPage } from "@/_pages/case-details";

export const metadata = { title: "Почта дела" };

export default async function Page({ params }: PageProps<"/cases/[caseNumber]/mail">) {
  const { caseNumber } = await params;
  const actor = await getCurrentActor();
  if (!actor) {
    redirect(`/login?returnTo=${encodeURIComponent(`/cases/${caseNumber}/mail`)}`);
  }

  const bundle = await loadAccessibleCaseByNumber(actor, caseNumber);
  if (!bundle) notFound();

  const traceId = extractTraceId(await headers());
  const mailData = await loadCaseMailWithAdapter(bundle.caseId, bundle.legalCase.number, traceId);

  return (
    <CaseMailPage
      caseId={bundle.caseId}
      legalCase={bundle.legalCase}
      actor={actor}
      canEdit={bundle.canEdit}
      threads={mailData.threads}
      unlinkedItems={mailData.unlinkedMessages.map((m) => ({
        id: m.externalMessageId,
        label: m.subject,
        meta: m.participants,
      }))}
      documentCount={bundle.documentCount}
      sourceAvailable={mailData.sourceAvailable}
      sourceProvider={mailData.sourceProvider}
      degradedReason={mailData.degradedReason}
    />
  );
}
