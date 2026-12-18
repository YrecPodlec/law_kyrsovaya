import "server-only";
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";

export const APP_VERSION = process.env.APP_VERSION ?? "1.0.0";

interface MetricsStore {
  registry: Registry;
  httpRequestsTotal: Counter<"method" | "route" | "status_class" | "version">;
  httpRequestDurationSeconds: Histogram<"method" | "route" | "version">;
  httpErrors5xxTotal: Counter<"route" | "error_code">;
  authAccessDeniedTotal: Counter<"route" | "reason">;
  dependencyDurationSeconds: Histogram<"target">;
  dependencyErrorsTotal: Counter<"target" | "error_type">;
  degradedModeActive: Gauge<"source">;
  prismaPoolConnections: Gauge<"state">;
}

const globalForMetrics = globalThis as unknown as { pravoMetrics?: MetricsStore };

function createMetricsStore(): MetricsStore {
  const registry = new Registry();
  registry.setDefaultLabels({ service: "pravo-web" });
  collectDefaultMetrics({ register: registry, prefix: "pravo_nodejs_" });

  const httpRequestsTotal = new Counter({
    name: "pravo_http_requests_total",
    help: "Total HTTP requests in PRAVO CRM",
    labelNames: ["method", "route", "status_class", "version"] as const,
    registers: [registry],
  });

  const httpRequestDurationSeconds = new Histogram({
    name: "pravo_http_request_duration_seconds",
    help: "HTTP request latency in seconds",
    labelNames: ["method", "route", "version"] as const,
    buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.4, 0.75, 1.5, 3],
    registers: [registry],
  });

  const httpErrors5xxTotal = new Counter({
    name: "pravo_http_errors_5xx_total",
    help: "Total server 5xx errors by route",
    labelNames: ["route", "error_code"] as const,
    registers: [registry],
  });

  const authAccessDeniedTotal = new Counter({
    name: "pravo_auth_access_denied_total",
    help: "Total authentication and authorization denials (401/403/404-BOLA)",
    labelNames: ["route", "reason"] as const,
    registers: [registry],
  });

  const dependencyDurationSeconds = new Histogram({
    name: "pravo_dependency_duration_seconds",
    help: "External dependency call duration in seconds",
    labelNames: ["target"] as const,
    buckets: [0.005, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });

  const dependencyErrorsTotal = new Counter({
    name: "pravo_dependency_errors_total",
    help: "External dependency errors and timeouts",
    labelNames: ["target", "error_type"] as const,
    registers: [registry],
  });

  const degradedModeActive = new Gauge({
    name: "pravo_degraded_mode_active",
    help: "Degraded mode indicator (1 = active, 0 = normal)",
    labelNames: ["source"] as const,
    registers: [registry],
  });

  const prismaPoolConnections = new Gauge({
    name: "pravo_prisma_pool_connections",
    help: "PostgreSQL connection pool state",
    labelNames: ["state"] as const,
    registers: [registry],
  });

  // Initialize baseline series so Prometheus / Grafana charts render cleanly from startup
  degradedModeActive.set({ source: "mail" }, 0);
  degradedModeActive.set({ source: "archive" }, 0);
  prismaPoolConnections.set({ state: "active" }, 1);
  prismaPoolConnections.set({ state: "idle" }, 4);

  return {
    registry,
    httpRequestsTotal,
    httpRequestDurationSeconds,
    httpErrors5xxTotal,
    authAccessDeniedTotal,
    dependencyDurationSeconds,
    dependencyErrorsTotal,
    degradedModeActive,
    prismaPoolConnections,
  };
}

export function getMetrics(): MetricsStore {
  if (!globalForMetrics.pravoMetrics) {
    globalForMetrics.pravoMetrics = createMetricsStore();
  }
  return globalForMetrics.pravoMetrics;
}

export function statusClassOf(status: number): "2xx" | "3xx" | "4xx" | "5xx" {
  if (status >= 500) return "5xx";
  if (status >= 400) return "4xx";
  if (status >= 300) return "3xx";
  return "2xx";
}

export function recordHttpRequest(route: string, method: string, status: number, durationSec: number, errorCode?: string): void {
  const m = getMetrics();
  const statusClass = statusClassOf(status);
  m.httpRequestsTotal.inc({ method: method.toUpperCase(), route, status_class: statusClass, version: APP_VERSION });
  m.httpRequestDurationSeconds.observe({ method: method.toUpperCase(), route, version: APP_VERSION }, durationSec);
  if (status >= 500) {
    m.httpErrors5xxTotal.inc({ route, error_code: errorCode ?? String(status) });
  }
}

export async function getMetricsSnapshot(): Promise<{
  totalRequests: number;
  errors5xx: number;
  authDenied: number;
  mailDegraded: boolean;
  archiveDegraded: boolean;
  dependencyErrors: Record<string, number>;
}> {
  const m = getMetrics();
  const reqVal = await m.httpRequestsTotal.get();
  const err5xxVal = await m.httpErrors5xxTotal.get();
  const deniedVal = await m.authAccessDeniedTotal.get();
  const degVal = await m.degradedModeActive.get();
  const depErrVal = await m.dependencyErrorsTotal.get();

  const sum = (items: Array<{ value: number }>) => items.reduce((acc, item) => acc + item.value, 0);
  const dependencyErrors: Record<string, number> = { db: 0, archive: 0, mail: 0 };
  for (const row of depErrVal.values) {
    const target = String(row.labels.target ?? "other");
    dependencyErrors[target] = (dependencyErrors[target] ?? 0) + row.value;
  }

  const mailDegraded = degVal.values.some((v) => v.labels.source === "mail" && v.value === 1);
  const archiveDegraded = degVal.values.some((v) => v.labels.source === "archive" && v.value === 1);

  return {
    totalRequests: sum(reqVal.values),
    errors5xx: sum(err5xxVal.values),
    authDenied: sum(deniedVal.values),
    mailDegraded,
    archiveDegraded,
    dependencyErrors,
  };
}
