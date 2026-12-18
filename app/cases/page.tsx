import { redirect } from "next/navigation";
import { getCurrentActor } from "@/shared/api/auth/session";
import { listAccessibleCases } from "@/shared/api/case-loader";
import { CaseListPage } from "@/_pages/case-list";

export const metadata = { title: "Дела" };

export default async function Page() {
  const actor = await getCurrentActor();
  if (!actor) {
    redirect("/login?returnTo=/cases");
  }
  const cases = await listAccessibleCases(actor);
  return <CaseListPage cases={cases} actor={actor} />;
}
