import { NextResponse } from "next/server";
import { getJwksDocument } from "@/shared/api/auth/oidc";

export async function GET() {
  return NextResponse.json(await getJwksDocument(), {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
