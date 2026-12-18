import { NextResponse } from "next/server";
import { getMetrics } from "@/shared/api/observability/metrics";
import { getOutageState } from "@/shared/api/settings";

export async function GET() {
  const metrics = getMetrics();
  const outages = await getOutageState();
  metrics.degradedModeActive.set({ source: "mail" }, outages.mailOutage ? 1 : 0);
  metrics.degradedModeActive.set({ source: "archive" }, outages.archiveOutage ? 1 : 0);

  const payload = await metrics.registry.metrics();
  return new NextResponse(payload, {
    status: 200,
    headers: {
      "Content-Type": metrics.registry.contentType,
      "Cache-Control": "no-store",
    },
  });
}
