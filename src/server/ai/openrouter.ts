import { z } from "zod";
import { BRAND } from "@/config/brand";
import { getServerEnv } from "@/config/env";
import {
  calculateSettlementBreakdown,
  formatTokenUnits,
  minGrossForSellerNet,
  parseTokenUnits,
} from "@/lib/math";
import type { AgentSide, AgentStrategy } from "@/lib/types";

export const aiProposalSchema = z.object({
  action: z.enum(["OFFER", "COUNTEROFFER", "ACCEPT", "REJECT"]),
  proposedGrossQuoteHuman: z.string().optional(),
  rationale: z.string().min(4).max(280),
});

export interface NegotiationTurnContext {
  negotiationId: string;
  userId: string;
  actingSide: AgentSide;
  actingStrategy: AgentStrategy;
  roundNumber: number;
  maxRounds: number;
  baseSymbol: string;
  baseDecimals: number;
  quantityRaw: bigint;
  quoteSymbol: string;
  quoteDecimals: number;
  feeBps: number;
  /**
   * STRICT PRIVACY INVARIANT:
   * Only the ACTING agent's own private constraint is passed here!
   * The counterparty's secret reservation price is NEVER passed to the prompt!
   */
  ownHardLimitRaw: bigint; // SELL: minNetReceive | BUY: maxTotalSpend
  lastCounterpartyGrossRaw: bigint | null;
  previousOwnGrossRaw: bigint | null;
  dailyUsdSpentSoFar: number;
}

export interface TurnDecision {
  action: "OFFER" | "COUNTEROFFER" | "ACCEPT" | "REJECT";
  proposedGrossRaw: bigint | null;
  rationalePublic: string;
  aiMode: "deterministic" | "openrouter";
  usage?: {
    provider: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
    estimatedCostUsd: number;
    fallbackUsed: boolean;
  };
}

/**
 * Computes a deterministic, strategy-aware proposal strictly honoring the acting agent's
 * own reservation limit without ever reading the opponent's secret reservation limit!
 */
export function computeDeterministicDecision(ctx: NegotiationTurnContext): TurnDecision {
  const {
    actingSide,
    actingStrategy,
    roundNumber,
    maxRounds,
    baseSymbol,
    baseDecimals,
    quantityRaw,
    quoteSymbol,
    quoteDecimals,
    feeBps,
    ownHardLimitRaw,
    lastCounterpartyGrossRaw,
    previousOwnGrossRaw,
  } = ctx;

  const qtyFmt = formatTokenUnits(quantityRaw, baseDecimals, 4);

  if (actingSide === "SELL") {
    // Seller's hard floor in GROSS terms so net >= ownHardLimitRaw
    const minGrossFloor = minGrossForSellerNet(ownHardLimitRaw, feeBps);

    // If buyer already made an offer that satisfies our net floor, decide whether to accept or counter
    if (lastCounterpartyGrossRaw !== null && lastCounterpartyGrossRaw >= minGrossFloor) {
      // Check if it meets our current target ask or if we're near final rounds
      const targetMarkupBps =
        actingStrategy === "conservative" ? 800n : actingStrategy === "balanced" ? 500n : 250n;
      const remainingRatio = BigInt(Math.max(0, maxRounds - roundNumber));
      const desiredMarkupBps = (targetMarkupBps * remainingRatio) / BigInt(Math.max(1, maxRounds));
      const targetAsk = minGrossFloor + (minGrossFloor * desiredMarkupBps) / 10_000n;

      if (lastCounterpartyGrossRaw >= targetAsk || roundNumber >= maxRounds - 1) {
        const bd = calculateSettlementBreakdown(lastCounterpartyGrossRaw, feeBps);
        return {
          action: "ACCEPT",
          proposedGrossRaw: lastCounterpartyGrossRaw,
          rationalePublic: `Accepted counterparty bid of ${formatTokenUnits(
            lastCounterpartyGrossRaw,
            quoteDecimals
          )} ${quoteSymbol} for ${qtyFmt} ${baseSymbol} (net proceeds verified after ${feeBps} bps fee: ${formatTokenUnits(
            bd.sellerNet,
            quoteDecimals
          )} ${quoteSymbol}).`,
          aiMode: "deterministic",
        };
      }
    }

    // Opening or concession ask above minGrossFloor
    const initialSpreadBps =
      actingStrategy === "conservative" ? 1200n : actingStrategy === "balanced" ? 800n : 450n;
    const openingAsk = minGrossFloor + (minGrossFloor * initialSpreadBps) / 10_000n;

    let nextAsk: bigint;
    if (roundNumber <= 1 || previousOwnGrossRaw === null) {
      nextAsk = openingAsk;
    } else {
      // Monotonic concession from previousOwnGrossRaw down toward minGrossFloor
      const stepFactorNum =
        actingStrategy === "conservative" ? 35n : actingStrategy === "balanced" ? 55n : 80n;
      const room = previousOwnGrossRaw > minGrossFloor ? previousOwnGrossRaw - minGrossFloor : 0n;
      const concession = (room * stepFactorNum) / 100n;
      nextAsk = previousOwnGrossRaw - concession;
      if (roundNumber >= maxRounds - 1) {
        nextAsk = minGrossFloor;
      }
    }

    // If buyer offered higher than our computed ask, accept buyer's better price immediately
    if (lastCounterpartyGrossRaw !== null && lastCounterpartyGrossRaw >= nextAsk && lastCounterpartyGrossRaw >= minGrossFloor) {
      return {
        action: "ACCEPT",
        proposedGrossRaw: lastCounterpartyGrossRaw,
        rationalePublic: `Counterparty bid meets seller schedule at ${formatTokenUnits(
          lastCounterpartyGrossRaw,
          quoteDecimals
        )} ${quoteSymbol}; locking OTC terms.`,
        aiMode: "deterministic",
      };
    }

    // Never violate minGrossFloor
    if (nextAsk < minGrossFloor) nextAsk = minGrossFloor;

    // Final round with incompatible counterparty offer -> clean rejection
    if (roundNumber >= maxRounds && lastCounterpartyGrossRaw !== null && lastCounterpartyGrossRaw < minGrossFloor) {
      return {
        action: "REJECT",
        proposedGrossRaw: null,
        rationalePublic: `Maximum negotiation rounds (${maxRounds}) exhausted without meeting seller net settlement threshold.`,
        aiMode: "deterministic",
      };
    }

    const bd = calculateSettlementBreakdown(nextAsk, feeBps);
    const isOpening = lastCounterpartyGrossRaw === null;
    return {
      action: isOpening ? "OFFER" : "COUNTEROFFER",
      proposedGrossRaw: nextAsk,
      rationalePublic: `${isOpening ? "Opening" : "Revised"} ask: ${formatTokenUnits(
        nextAsk,
        quoteDecimals
      )} ${quoteSymbol} gross for ${qtyFmt} ${baseSymbol} (${feeBps} bps protocol fee = ${formatTokenUnits(
        bd.protocolFee,
        quoteDecimals
      )} ${quoteSymbol}).`,
      aiMode: "deterministic",
    };
  }

  // BUY SIDE
  const maxGrossCeiling = ownHardLimitRaw;

  if (lastCounterpartyGrossRaw !== null && lastCounterpartyGrossRaw <= maxGrossCeiling) {
    const targetDiscountBps =
      actingStrategy === "conservative" ? 800n : actingStrategy === "balanced" ? 450n : 200n;
    const remainingRatio = BigInt(Math.max(0, maxRounds - roundNumber));
    const desiredDiscountBps =
      (targetDiscountBps * remainingRatio) / BigInt(Math.max(1, maxRounds));
    const targetBid = maxGrossCeiling - (maxGrossCeiling * desiredDiscountBps) / 10_000n;

    if (lastCounterpartyGrossRaw <= targetBid || roundNumber >= maxRounds - 1) {
      const bd = calculateSettlementBreakdown(lastCounterpartyGrossRaw, feeBps);
      return {
        action: "ACCEPT",
        proposedGrossRaw: lastCounterpartyGrossRaw,
        rationalePublic: `Accepted seller ask of ${formatTokenUnits(
          lastCounterpartyGrossRaw,
          quoteDecimals
        )} ${quoteSymbol} for ${qtyFmt} ${baseSymbol} within buyer mandate (${feeBps} bps fee = ${formatTokenUnits(
          bd.protocolFee,
          quoteDecimals
        )} ${quoteSymbol}).`,
        aiMode: "deterministic",
      };
    }
  }

  const initialDiscountBps =
    actingStrategy === "conservative" ? 1200n : actingStrategy === "balanced" ? 800n : 450n;
  const openingBid = maxGrossCeiling - (maxGrossCeiling * initialDiscountBps) / 10_000n;

  let nextBid: bigint;
  if (previousOwnGrossRaw === null) {
    nextBid = openingBid > 0n ? openingBid : 1n;
  } else {
    const stepFactorNum =
      actingStrategy === "conservative" ? 35n : actingStrategy === "balanced" ? 58n : 82n;
    const room = maxGrossCeiling > previousOwnGrossRaw ? maxGrossCeiling - previousOwnGrossRaw : 0n;
    nextBid = previousOwnGrossRaw + (room * stepFactorNum) / 100n;
    if (roundNumber >= maxRounds - 1) {
      nextBid = maxGrossCeiling;
    }
  }

  if (nextBid > maxGrossCeiling) nextBid = maxGrossCeiling;
  if (nextBid <= 0n) nextBid = 1n;

  if (lastCounterpartyGrossRaw !== null && lastCounterpartyGrossRaw <= nextBid && lastCounterpartyGrossRaw <= maxGrossCeiling) {
    return {
      action: "ACCEPT",
      proposedGrossRaw: lastCounterpartyGrossRaw,
      rationalePublic: `Seller ask of ${formatTokenUnits(
        lastCounterpartyGrossRaw,
        quoteDecimals
      )} ${quoteSymbol} is within buyer concession curve; accepting agreement.`,
      aiMode: "deterministic",
    };
  }

  if (roundNumber >= maxRounds && lastCounterpartyGrossRaw !== null && lastCounterpartyGrossRaw > maxGrossCeiling) {
    return {
      action: "REJECT",
      proposedGrossRaw: null,
      rationalePublic: `Round cap (${maxRounds}) reached; counterparty ask remains above buyer maximum total spend.`,
      aiMode: "deterministic",
    };
  }

  return {
    action: lastCounterpartyGrossRaw === null ? "OFFER" : "COUNTEROFFER",
    proposedGrossRaw: nextBid,
    rationalePublic: `Counteroffer bid: ${formatTokenUnits(
      nextBid,
      quoteDecimals
    )} ${quoteSymbol} total for ${qtyFmt} ${baseSymbol} (round ${roundNumber}/${maxRounds}).`,
    aiMode: "deterministic",
  };
}

/**
 * Optional OpenRouter adapter with strict budget cap, JSON schema validation,
 * deterministic limit enforcement (LLM can NEVER breach user net floor or spend cap),
 * and automatic deterministic fallback.
 */
export async function generateNegotiationTurn(
  ctx: NegotiationTurnContext
): Promise<TurnDecision> {
  const env = getServerEnv();
  const det = computeDeterministicDecision(ctx);

  if (env.AI_PROVIDER !== "openrouter" || !env.AI_API_KEY || !env.AI_MODEL) {
    return det;
  }

  // Never let an LLM override a deterministic ACCEPT or miss final-round convergence!
  if (det.action === "ACCEPT" || ctx.roundNumber >= ctx.maxRounds - 1) {
    return det;
  }

  if (ctx.dailyUsdSpentSoFar >= env.AI_DAILY_BUDGET_USD) {
    return {
      ...det,
      usage: {
        provider: "openrouter",
        model: env.AI_MODEL,
        promptTokens: 0,
        completionTokens: 0,
        estimatedCostUsd: 0,
        fallbackUsed: true,
      },
    };
  }

  const hardBoundHuman =
    ctx.actingSide === "SELL"
      ? `Minimum Gross Ask Allowed (to guarantee net floor after ${ctx.feeBps} bps fee): ${formatTokenUnits(
          minGrossForSellerNet(ctx.ownHardLimitRaw, ctx.feeBps),
          ctx.quoteDecimals,
          ctx.quoteDecimals
        )} ${ctx.quoteSymbol}`
      : `Maximum Gross Bid Allowed: ${formatTokenUnits(
          ctx.ownHardLimitRaw,
          ctx.quoteDecimals,
          ctx.quoteDecimals
        )} ${ctx.quoteSymbol}`;

  const lastOpponentHuman =
    ctx.lastCounterpartyGrossRaw !== null
      ? `${formatTokenUnits(ctx.lastCounterpartyGrossRaw, ctx.quoteDecimals, ctx.quoteDecimals)} ${ctx.quoteSymbol}`
      : "None yet";

  const systemPrompt =
    "You are an institutional OTC negotiation agent for Munara on Solana Mainnet. Output ONLY valid JSON matching {\"action\":\"OFFER\"|\"COUNTEROFFER\"|\"ACCEPT\"|\"REJECT\",\"proposedGrossQuoteHuman\":\"123.45\",\"rationale\":\"concise institutional note\"}. Never reveal private limits in rationale.";

  const userPrompt = [
    `Side: ${ctx.actingSide} | Strategy: ${ctx.actingStrategy} | Round: ${ctx.roundNumber}/${ctx.maxRounds}`,
    `Quantity: ${formatTokenUnits(ctx.quantityRaw, ctx.baseDecimals)} ${ctx.baseSymbol}`,
    hardBoundHuman,
    `Counterparty last gross quote: ${lastOpponentHuman}`,
    `Suggested baseline quote: ${
      det.proposedGrossRaw ? formatTokenUnits(det.proposedGrossRaw, ctx.quoteDecimals, ctx.quoteDecimals) : "N/A"
    }`,
  ].join("\n");

  try {
    const modelLower = env.AI_MODEL.toLowerCase();
    const isReasoningFlash =
      modelLower.startsWith("google/gemini-3") || modelLower.includes("deepseek");
    const res = await fetch(`${env.AI_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.AI_API_KEY}`,
        "HTTP-Referer": env.NEXT_PUBLIC_APP_URL,
        "X-Title": BRAND.name,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.AI_MODEL,
        max_tokens: env.AI_MAX_TOKENS,
        temperature: 0.2,
        response_format: { type: "json_object" },
        ...(isReasoningFlash ? { reasoning: { effort: "low" } } : {}),
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const body = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    };

    const rawContent = (body.choices?.[0]?.message?.content ?? "").trim();
    const cleanedJson = rawContent
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    const parsedJson = aiProposalSchema.parse(JSON.parse(cleanedJson));

    const promptTokens = body.usage?.prompt_tokens ?? 120;
    const completionTokens = body.usage?.completion_tokens ?? 60;
    const estimatedCostUsd =
      typeof body.usage?.cost === "number"
        ? Number(body.usage.cost.toFixed(6))
        : Number(((promptTokens * 0.5 + completionTokens * 3.0) / 1_000_000).toFixed(6));

    // HARD DETERMINISTIC GUARDRAIL: Reject/fallback if LLM violates hard financial limits!
    if (parsedJson.action === "ACCEPT") {
      if (ctx.lastCounterpartyGrossRaw === null) throw new Error("NO_OFFER_TO_ACCEPT");
      if (ctx.actingSide === "SELL") {
        const floor = minGrossForSellerNet(ctx.ownHardLimitRaw, ctx.feeBps);
        if (ctx.lastCounterpartyGrossRaw < floor) throw new Error("LLM_VIOLATED_SELLER_NET_FLOOR");
      } else {
        if (ctx.lastCounterpartyGrossRaw > ctx.ownHardLimitRaw) {
          throw new Error("LLM_VIOLATED_BUYER_MAX_SPEND");
        }
      }
      return {
        action: "ACCEPT",
        proposedGrossRaw: ctx.lastCounterpartyGrossRaw,
        rationalePublic: parsedJson.rationale,
        aiMode: "openrouter",
        usage: {
          provider: "openrouter",
          model: env.AI_MODEL,
          promptTokens,
          completionTokens,
          estimatedCostUsd,
          fallbackUsed: false,
        },
      };
    }

    if (parsedJson.action === "OFFER" || parsedJson.action === "COUNTEROFFER") {
      if (!parsedJson.proposedGrossQuoteHuman) throw new Error("MISSING_QUOTE");
      const rawQuote = parseTokenUnits(parsedJson.proposedGrossQuoteHuman, ctx.quoteDecimals);
      if (ctx.actingSide === "SELL") {
        const floor = minGrossForSellerNet(ctx.ownHardLimitRaw, ctx.feeBps);
        if (rawQuote < floor) throw new Error("LLM_QUOTE_BELOW_SELLER_FLOOR");
      } else {
        if (rawQuote > ctx.ownHardLimitRaw) throw new Error("LLM_QUOTE_ABOVE_BUYER_CAP");
      }
      return {
        action: ctx.lastCounterpartyGrossRaw === null ? "OFFER" : "COUNTEROFFER",
        proposedGrossRaw: rawQuote,
        rationalePublic: parsedJson.rationale,
        aiMode: "openrouter",
        usage: {
          provider: "openrouter",
          model: env.AI_MODEL,
          promptTokens,
          completionTokens,
          estimatedCostUsd,
          fallbackUsed: false,
        },
      };
    }

    return {
      ...det,
      usage: {
        provider: "openrouter",
        model: env.AI_MODEL,
        promptTokens,
        completionTokens,
        estimatedCostUsd,
        fallbackUsed: true,
      },
    };
  } catch {
    return {
      ...det,
      usage: {
        provider: "openrouter",
        model: env.AI_MODEL || "unconfigured",
        promptTokens: 0,
        completionTokens: 0,
        estimatedCostUsd: 0,
        fallbackUsed: true,
      },
    };
  }
}
