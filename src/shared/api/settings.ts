import "server-only";
import { getDb } from "./db";
import { getMetrics } from "./observability/metrics";

export type OutageKey = "mail_outage" | "archive_outage";

const fallbackFlags: Record<OutageKey, boolean> = {
  mail_outage: false,
  archive_outage: false,
};

export async function isOutageSimulated(key: OutageKey): Promise<boolean> {
  try {
    const row = await getDb().systemSetting.findUnique({ where: { key } });
    const active = row?.value === "true";
    fallbackFlags[key] = active;
    return active;
  } catch {
    return fallbackFlags[key];
  }
}

export async function setOutageSimulated(key: OutageKey, enabled: boolean): Promise<boolean> {
  fallbackFlags[key] = enabled;
  const source = key === "mail_outage" ? "mail" : "archive";
  getMetrics().degradedModeActive.set({ source }, enabled ? 1 : 0);

  try {
    await getDb().systemSetting.upsert({
      where: { key },
      update: { value: enabled ? "true" : "false" },
      create: { key, value: enabled ? "true" : "false" },
    });
  } catch {
    // keep in-memory fallback if DB unavailable
  }
  return enabled;
}

export async function getOutageState(): Promise<{ mailOutage: boolean; archiveOutage: boolean }> {
  const [mailOutage, archiveOutage] = await Promise.all([
    isOutageSimulated("mail_outage"),
    isOutageSimulated("archive_outage"),
  ]);
  return { mailOutage, archiveOutage };
}
