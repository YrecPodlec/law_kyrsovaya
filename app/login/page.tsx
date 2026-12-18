import { redirect } from "next/navigation";
import { getDb } from "@/shared/api/db";
import { getCurrentActor } from "@/shared/api/auth/session";
import { LoginPage, type LoginDirectoryEntry } from "@/_pages/login";

export const metadata = { title: "Корпоративный вход (SSO)" };

const ROLE_DESCRIPTIONS: Record<string, string> = {
  "emp-smirnova": "Ведёт дела CASE-001 и CASE-002. Полные права на редактирование, сроки и привязку материалов; дело CASE-003 скрыто (BOLA).",
  "emp-orlov": "Ведёт конфиденциальное дело CASE-003 (товарный знак). Не имеет доступа к делам CASE-001 и CASE-002 (проверка BOLA).",
  "emp-morozova": "Помощник юриста по делам CASE-001 и CASE-002. Только чтение карточек, документов и переписки (запись возвращает 403).",
  "emp-volkov": "Администратор ИБ и стенда: управление ролями AD, назначениями, оффбординг, аудит, живые метрики и имитация сбоев.",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; returnTo?: string }>;
}) {
  const actor = await getCurrentActor();
  if (actor) {
    redirect(actor.role === "ADMIN" ? "/admin" : "/cases");
  }

  const sp = await searchParams;
  const rows = await getDb().lawyer.findMany({ orderBy: [{ role: "asc" }, { name: "asc" }] });

  const employees: LoginDirectoryEntry[] = rows.map((r) => ({
    oidcSub: r.oidcSub,
    name: r.name,
    email: r.email,
    role: r.role,
    adGroup: r.adGroup,
    isActive: r.isActive,
    description: ROLE_DESCRIPTIONS[r.oidcSub] ?? "Сотрудник юридической фирмы.",
  }));

  const returnTo = sp.returnTo && sp.returnTo.startsWith("/") && !sp.returnTo.startsWith("//") ? sp.returnTo : "/cases";
  return <LoginPage employees={employees} error={sp.error} returnTo={returnTo} />;
}
