import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedContext } from "@/server/auth/session";
import { approveAgreement } from "@/server/engine/orchestrator";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const { id } = await context.params;
  const result = await approveAgreement({ agreementId: id, userId: ctx.user.id });
  if (!result.ok) {
    return NextResponse.json({ error: result.reason || "APPROVAL_FAILED" }, { status: 400 });
  }
  return NextResponse.json(result);
}
