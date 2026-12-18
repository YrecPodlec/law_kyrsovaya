import { NextResponse } from "next/server";

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance?: string;
  traceId?: string;
}

export function problemResponse(
  status: number,
  title: string,
  detail: string,
  options: { traceId?: string; instance?: string; type?: string; headers?: Record<string, string> } = {},
): NextResponse<ProblemDetails> {
  const body: ProblemDetails = {
    type: options.type ?? "about:blank",
    title,
    status,
    detail,
    ...(options.instance ? { instance: options.instance } : {}),
    ...(options.traceId ? { traceId: options.traceId } : {}),
  };

  const headers: Record<string, string> = {
    "Content-Type": "application/problem+json; charset=utf-8",
    ...(options.traceId ? { "X-Request-ID": options.traceId } : {}),
    ...(options.headers ?? {}),
  };

  return NextResponse.json(body, { status, headers });
}
