import { NextRequest, NextResponse } from "next/server";
import { getRuntimeDiagnostics, getServerEnv } from "@/config/env";
import { getAuthenticatedContext } from "@/server/auth/session";
import { refreshUserIntpEligibility } from "@/server/chain/verifier";
import { repo } from "@/server/db/store";
import { getUserWorkspaceData, reconcileExpirationsAndQuotas } from "@/server/engine/orchestrator";

export async function GET(req: NextRequest) {
  const diag = getRuntimeDiagnostics();
  const env = getServerEnv();
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({ error: "UNAUTHORIZED", diagnostics: diag }, { status: 401 });
  }

  await reconcileExpirationsAndQuotas();

  if (req.nextUrl.searchParams.get("refreshIntp") === "1") {
    try {
      const updated = await refreshUserIntpEligibility({
        userId: ctx.user.id,
        walletAddress: ctx.user.walletAddress,
      });
      await repo.saveTokenAccess(updated);
    } catch {
      // Keep last verified cache if RPC temporarily fails
    }
  }

  const workspace = await getUserWorkspaceData(ctx.user.id, ctx.user.walletAddress);
  return NextResponse.json({
    user: ctx.user,
    session: {
      chainId: ctx.session.chainId,
      isSimulation: ctx.session.isSimulation,
      expiresAt: ctx.session.expiresAt,
    },
    ...workspace,
    protocolConfig: {
      baseFeeBps: env.PROTOCOL_BASE_FEE_BPS,
      holderFeeBps: env.PROTOCOL_HOLDER_FEE_BPS,
      maxFeeBps: env.PROTOCOL_MAX_FEE_BPS,
      baseAgentLimit: env.INTP_BASE_AGENT_LIMIT,
      holderAgentLimit: env.INTP_HOLDER_AGENT_LIMIT,
      intpHolderThreshold: env.INTP_HOLDER_THRESHOLD || "10000",
      slotPriceUsdc: env.PAID_AGENT_SLOT_PRICE_USDC,
      slotDurationDays: env.PAID_AGENT_SLOT_DURATION_DAYS,
      dailyAiBudgetUsd: env.AI_DAILY_BUDGET_USD,
      intpTokenAddress: env.NEXT_PUBLIC_INTP_TOKEN_ADDRESS || null,
      otcContractAddress: env.NEXT_PUBLIC_OTC_CONTRACT_ADDRESS || null,
      slotPaymentContractAddress: env.NEXT_PUBLIC_SLOT_PAYMENT_CONTRACT_ADDRESS || null,
    },
    diagnostics: diag,
  });
}
