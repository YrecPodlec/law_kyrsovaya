import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getCurrentActor } from "@/shared/api/auth/session";
import { loadAccessibleCaseByNumber } from "@/shared/api/case-loader";
import { extractTraceId } from "@/shared/api/observability/trace";
import { recordAudit } from "@/shared/api/audit";
import { getMetrics } from "@/shared/api/observability/metrics";
import { CaseDetailsPage } from "@/_pages/case-details";

export const metadata = { title: "Обзор дела" };

export default async function Page({ params }: PageProps<"/cases/[caseNumber]">) {
  const { caseNumber } = await params;
  const actor = await getCurrentActor();
  if (!actor) {
    redirect(`/login?returnTo=${encodeURIComponent(`/cases/${caseNumber}`)}`);
  }

  const bundle = await loadAccessibleCaseByNumber(actor, caseNumber);
  if (!bundle) {
    const traceId = extractTraceId(await headers());
    getMetrics().authAccessDeniedTotal.inc({ route: "/cases/{caseNumber}", reason: "404_bola" });
    await recordAudit({
      traceId,
      actorId: actor.id,
      actorSub: actor.oidcSub,
      actorRole: actor.role,
      event: "access.case_denied",
      outcome: "DENIED",
      resourceType: "LegalCase",
      resourceId: caseNumber,
      route: "/cases/{caseNumber}",
      detail: `Отказ в открытии карточки ${caseNumber} (не существует или нет назначения — возвращён 404).`,
    });
    notFound();
  }

  return (
    <CaseDetailsPage
      caseId={bundle.caseId}
      statusCode={bundle.statusCode}
      canEdit={bundle.canEdit}
      documentCount={bundle.documentCount}
      threadCount={bundle.threadCount}
      legalCase={bundle.legalCase}
      actor={actor}
    />
  );
}
