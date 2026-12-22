import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRuntimeDiagnostics } from "@/config/env";
import { parseTokenUnits } from "@/lib/math";
import { isValidSolanaAddress } from "@/lib/solana";
import { checkRateLimit, getAuthenticatedContext } from "@/server/auth/session";
import { repo } from "@/server/db/store";
import { runOrchestrationCycle } from "@/server/engine/orchestrator";

const createAgentSchema = z.object({
  name: z.string().trim().min(2).max(80),
  side: z.enum(["BUY", "SELL"]),
  baseTokenAddress: z.string().trim().refine(isValidSolanaAddress, "Invalid Solana mint"),
  baseTokenSymbol: z.string().trim().min(1).max(16),
  baseTokenDecimals: z.number().int().min(0).max(36),
  quoteTokenAddress: z.string().trim().refine(isValidSolanaAddress, "Invalid Solana mint"),
  quoteTokenSymbol: z.string().trim().min(1).max(16),
  quoteTokenDecimals: z.number().int().min(0).max(36),
  quantityHuman: z.string().trim().min(1).max(64),
  limitQuoteHuman: z.string().trim().min(1).max(64),
  strategy: z.enum(["conservative", "balanced", "aggressive"]).default("balanced"),
  maxRounds: z.number().int().min(1).max(10).default(5),
  expiryHours: z.number().min(0.25).max(720).default(72),
  designatedCounterparty: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null)),
  publicVisibility: z.boolean().default(true),
  activateNow: z.boolean().default(true),
});

export async function POST(req: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  if (!checkRateLimit(`create-agent:${ctx.user.id}`, 20, 60_000)) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  try {
    const input = createAgentSchema.parse(await req.json());
    if (input.baseTokenAddress.trim() === input.quoteTokenAddress.trim()) {
      return NextResponse.json(
        { error: "BASE_AND_QUOTE_TOKENS_MUST_DIFFER" },
        { status: 400 }
      );
    }
    if (
      input.designatedCounterparty &&
      !isValidSolanaAddress(input.designatedCounterparty)
    ) {
      return NextResponse.json(
        { error: "INVALID_COUNTERPARTY_ADDRESS" },
        { status: 400 }
      );
    }
    if (
      input.designatedCounterparty &&
      input.designatedCounterparty.trim() === ctx.user.walletAddress.trim()
    ) {
      return NextResponse.json(
        { error: "CANNOT_DESIGNATE_OWN_WALLET" },
        { status: 400 }
      );
    }

    const quantityRaw = parseTokenUnits(input.quantityHuman, input.baseTokenDecimals);
    const rawQuoteInput = parseTokenUnits(input.limitQuoteHuman, input.quoteTokenDecimals);
    if (quantityRaw <= 0n || rawQuoteInput <= 0n) {
      return NextResponse.json(
        { error: "AMOUNTS_MUST_BE_POSITIVE" },
        { status: 400 }
      );
    }
    const sellerAccess =
      input.side === "SELL"
        ? await repo.getOrInitTokenAccess(ctx.user.id, ctx.user.walletAddress)
        : null;
    const appliedFeeBps = sellerAccess?.feeBps ?? 20;
    const limitQuoteRaw =
      input.side === "SELL"
        ? rawQuoteInput - (rawQuoteInput * BigInt(appliedFeeBps)) / 10_000n
        : rawQuoteInput;

    const diag = getRuntimeDiagnostics();
    const expiresAt = new Date(
      Date.now() + Math.round(input.expiryHours * 3600 * 1000)
    ).toISOString();

    const draft = await repo.createDraftAgent({
      ownerUserId: ctx.user.id,
      ownerWallet: ctx.user.walletAddress,
      name: input.name,
      side: input.side,
      chainId: diag.chainId,
      baseTokenAddress: input.baseTokenAddress,
      baseTokenSymbol: input.baseTokenSymbol,
      baseTokenDecimals: input.baseTokenDecimals,
      quoteTokenAddress: input.quoteTokenAddress,
      quoteTokenSymbol: input.quoteTokenSymbol,
      quoteTokenDecimals: input.quoteTokenDecimals,
      quantityRaw: quantityRaw.toString(),
      limitQuoteRaw: limitQuoteRaw.toString(),
      strategy: input.strategy,
      maxRounds: input.maxRounds,
      designatedCounterparty: input.designatedCounterparty,
      publicVisibility: input.publicVisibility,
      expiresAt,
    });

    if (!input.activateNow) {
      return NextResponse.json({
        agent: draft,
        activated: false,
      });
    }

    const activation = await repo.activateAgentAtomic(draft.id, ctx.user.id);
    if (!activation.ok) {
      return NextResponse.json(
        {
          agent: draft,
          activated: false,
          activationError: activation.reason,
          usedSlots: activation.usedSlots,
          totalSlots: activation.totalSlots,
        },
        { status: 409 }
      );
    }

    const orchestration = await runOrchestrationCycle(12);

    return NextResponse.json({
      agent: activation.agent ?? draft,
      activated: true,
      usedSlots: activation.usedSlots,
      totalSlots: activation.totalSlots,
      orchestration,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "INVALID_AGENT_CONFIGURATION" },
      { status: 400 }
    );
  }
}
