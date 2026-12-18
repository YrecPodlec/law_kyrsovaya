import { WorkspaceShell } from "@/widgets/workspace-shell";
import type { CaseSummaryItem } from "@/shared/api/case-loader";
import type { AuthActor } from "@/shared/lib/rbac";
import { CaseListClient } from "./case-list-client";

export function CaseListPage({ cases, actor }: { cases: CaseSummaryItem[]; actor: AuthActor }) {
  return (
    <WorkspaceShell actor={actor}>
      <CaseListClient cases={cases} actor={actor} />
    </WorkspaceShell>
  );
}
