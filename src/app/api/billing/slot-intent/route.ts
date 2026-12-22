import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isValidSolanaSignature } from "@/lib/solana";
import { checkRateLimit, getAuthenticatedContext } from "@/server/auth/session";
import {
  confirmSlotPurchasePayment,
  createSlotPurchaseIntent,
} from "@/server/engine/orchestrator";

const confirmSchema = z.object({
  paymentIntentId: z.string().uuid(),
  txHash: z.string().trim().refine(isValidSolanaSignature, "Invalid Solana tx signature").optional(),
  simulate: z.boolean().optional(),
});

export async function POST() {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  if (!checkRateLimit(`slot-intent:${ctx.user.id}`, 15, 60_000)) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  const intent = await createSlotPurchaseIntent({
    userId: ctx.user.id,
    payerWallet: ctx.user.walletAddress,
  });
  return NextResponse.json({ intent });
}

export async function PUT(req: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  if (!checkRateLimit(`slot-confirm:${ctx.user.id}`, 15, 60_000)) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  try {
    const body = confirmSchema.parse(await req.json());
    const res = await confirmSlotPurchasePayment({
      paymentIntentId: body.paymentIntentId,
      userId: ctx.user.id,
      txHash: body.txHash,
      simulate: body.simulate,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.reason || "CONFIRM_FAILED" }, { status: 400 });
    }
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "INVALID_REQUEST" },
      { status: 400 }
    );
  }
}
