import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getAuthenticatedContext } from "@/server/auth/session";
import { processEscrowAction } from "@/server/engine/orchestrator";

const actionSchema = z.object({
  action: z.enum(["ESCROW", "FULFILL", "CANCEL"]),
  txHash: z.string().trim().min(32).max(8400).optional(),
  simulate: z.boolean().optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  if (!checkRateLimit(`order-action:${ctx.user.id}`, 20, 60_000)) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  try {
    const { id } = await context.params;
    const body = actionSchema.parse(await req.json());
    const result = await processEscrowAction({
      orderId: id,
      userId: ctx.user.id,
      action: body.action,
      txHash: body.txHash,
      simulate: body.simulate,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.reason || "ORDER_ACTION_FAILED" }, { status: 400 });
    }
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "INVALID_PAYLOAD" },
      { status: 400 }
    );
  }
}
