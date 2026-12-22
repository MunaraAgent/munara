import { NextResponse } from "next/server";
import { getRuntimeDiagnostics } from "@/config/env";
import { repo } from "@/server/db/store";

export async function GET() {
  const diag = getRuntimeDiagnostics();
  const snapshot = await repo.getPublicNetworkSnapshot();
  return NextResponse.json({
    ...snapshot,
    diagnostics: diag,
    fetchedAt: new Date().toISOString(),
  });
}
