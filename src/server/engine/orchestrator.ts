import crypto from "node:crypto";
import { SOLANA_MAINNET_DEFAULTS, getRuntimeDiagnostics, getServerEnv } from "@/config/env";
import {
  calculateSettlementBreakdown,
  minGrossForSellerNet,
  validateAgreementConstraints,
} from "@/lib/math";
import {
  SLOT_CONSUMING_STATUSES,
  type AgentRecord,
  type AgentSlotEntitlementRecord,
  type AgreementRecord,
  type NegotiationMessageRecord,
  type NegotiationRecord,
  type OrderRecord,
  type PaymentIntentRecord,
  type PaymentRecord,
  type ProtocolFeeRecord,
  type TradeRecord,
} from "@/lib/types";
import { generateNegotiationTurn } from "@/server/ai/openrouter";
import {
  type ExpectedOtcOrderVerification,
  verifyAtomicOtcSettlementOnChain,
  verifyOrderCancelAuthorization,
  verifySlotPaymentOnChain,
  verifyStagedOtcWireTransaction,
} from "@/server/chain/verifier";
import { getSupabaseAdmin, mapAgent, readLocalSnapshot, repo, withLocalTx } from "@/server/db/store";

/**
 * Safe expiration & excess-slot reconciliation.
 * If a 30-day paid slot expires, only idle Active/Matching agents are paused;
 * escrowed orders and prior agreements are NEVER cancelled or seized.
 */
export async function reconcileExpirationsAndQuotas(): Promise<{
  expiredAgents: number;
  expiredEntitlements: number;
  pausedExcessAgents: number;
}> {
  const env = getServerEnv();
  const sb = getSupabaseAdmin();
  const now = new Date();
  const nowIso = now.toISOString();

  if (sb) {
    const { data: expAg } = await sb
      .from("agents")
      .update({ status: "Expired", updated_at: nowIso })
      .in("status", ["Draft", "Active", "Matching"])
      .lte("expires_at", nowIso)
      .select("id");

    const { data: expEnt } = await sb
      .from("agent_slot_entitlements")
      .update({ status: "Expired" })
      .eq("status", "Active")
      .lte("expires_at", nowIso)
      .select("id, user_id");

    let pausedExcess = 0;
    const affectedUsers = new Set((expEnt ?? []).map((e) => String(e.user_id)));
    for (const userId of affectedUsers) {
      const { data: userRow } = await sb.from("users").select("*").eq("id", userId).maybeSingle();
      if (!userRow) continue;
      const quota = await repo.getSlotQuotaState(userId, userRow.wallet_address);
      if (quota.usedSlots > quota.totalSlots) {
        const excessCount = quota.usedSlots - quota.totalSlots;
        const { data: pausable } = await sb
          .from("agents")
          .select("id")
          .eq("owner_user_id", userId)
          .in("status", ["Active", "Matching"])
          .order("created_at", { ascending: false })
          .limit(excessCount);
        for (const p of pausable ?? []) {
          await sb.from("agents").update({ status: "Paused", updated_at: nowIso }).eq("id", p.id);
          await sb.from("intents").update({ status: "Paused", updated_at: nowIso }).eq("agent_id", p.id);
          pausedExcess += 1;
        }
      }
    }

    return {
      expiredAgents: expAg?.length ?? 0,
      expiredEntitlements: expEnt?.length ?? 0,
      pausedExcessAgents: pausedExcess,
    };
  }

  return withLocalTx((db) => {
    let expiredAgents = 0;
    let expiredEntitlements = 0;
    let pausedExcessAgents = 0;
    const nowMs = now.getTime();

    for (const ag of db.agents) {
      if (
        ["Draft", "Active", "Matching"].includes(ag.status) &&
        new Date(ag.expiresAt).getTime() <= nowMs
      ) {
        ag.status = "Expired";
        ag.updatedAt = nowIso;
        const intent = db.intents.find((i) => i.agentId === ag.id);
        if (intent) intent.status = "Expired";
        expiredAgents += 1;
      }
    }

    const affectedUsers = new Set<string>();
    for (const ent of db.slotEntitlements) {
      if (ent.status === "Active" && new Date(ent.expiresAt).getTime() <= nowMs) {
        ent.status = "Expired";
        affectedUsers.add(ent.userId);
        expiredEntitlements += 1;
      }
    }

    for (const userId of affectedUsers) {
      const access = db.tokenAccess.find((t) => t.userId === userId);
      const included = access?.includedSlots ?? env.INTP_BASE_AGENT_LIMIT;
      const paid = db.slotEntitlements
        .filter(
          (e) =>
            e.userId === userId &&
            e.status === "Active" &&
            new Date(e.expiresAt).getTime() > nowMs
        )
        .reduce((acc, e) => acc + e.slotsGranted, 0);
      const totalAllowed = included + paid;

      const consuming = db.agents.filter(
        (a) =>
          a.ownerUserId === userId &&
          (SLOT_CONSUMING_STATUSES as readonly string[]).includes(a.status)
      );
      if (consuming.length > totalAllowed) {
        const excess = consuming.length - totalAllowed;
        // Safely pause only idle Active/Matching agents (never touch Negotiating/Settling escrows)
        const pausable = consuming
          .filter((a) => a.status === "Active" || a.status === "Matching")
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, excess);

        for (const ag of pausable) {
          ag.status = "Paused";
          ag.updatedAt = nowIso;
          const intent = db.intents.find((i) => i.agentId === ag.id);
          if (intent) intent.status = "Paused";
          pausedExcessAgents += 1;
        }
      }
    }

    return { expiredAgents, expiredEntitlements, pausedExcessAgents };
  });
}

function areAgentsCompatible(
  seller: AgentRecord,
  buyer: AgentRecord,
  sellerFeeBps: number,
  nowMs: number
): boolean {
  if (seller.side !== "SELL" || buyer.side !== "BUY") return false;
  if (seller.ownerUserId === buyer.ownerUserId) return false;
  if (seller.ownerWallet.trim() === buyer.ownerWallet.trim()) return false;
  if (seller.chainId !== buyer.chainId) return false;
  if (seller.baseTokenAddress.trim() !== buyer.baseTokenAddress.trim()) return false;
  if (seller.quoteTokenAddress.trim() !== buyer.quoteTokenAddress.trim()) return false;
  if (BigInt(seller.quantityRaw) !== BigInt(buyer.quantityRaw)) return false;
  if (new Date(seller.expiresAt).getTime() <= nowMs) return false;
  if (new Date(buyer.expiresAt).getTime() <= nowMs) return false;

  if (
    seller.designatedCounterparty &&
    seller.designatedCounterparty.trim() !== buyer.ownerWallet.trim()
  ) {
    return false;
  }
  if (
    buyer.designatedCounterparty &&
    buyer.designatedCounterparty.trim() !== seller.ownerWallet.trim()
  ) {
    return false;
  }

  // Deterministic reservation compatibility: Buyer's max gross spend must cover Seller's net minimum + protocol fee
  const minRequiredGross = minGrossForSellerNet(BigInt(seller.limitQuoteRaw), sellerFeeBps);
  const buyerMaxGross = BigInt(buyer.limitQuoteRaw);
  return buyerMaxGross >= minRequiredGross;
}

/**
 * Deterministic Matching Engine over real stored intents/agents.
 * Prevents self-matching and duplicate negotiation sessions.
 */
export async function runDeterministicMatchingPass(): Promise<{
  matchesCreated: number;
  negotiationIds: string[];
}> {
  const env = getServerEnv();
  const sb = getSupabaseAdmin();
  const now = new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  if (sb) {
    const { data: openAgents } = await sb
      .from("agents")
      .select("*")
      .in("status", ["Active", "Matching"])
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: true });

    const agents = (openAgents ?? []).map(mapAgent);
    const sellers = agents.filter((a) => a.side === "SELL");
    const buyers = agents.filter((a) => a.side === "BUY");
    const usedAgentIds = new Set<string>();
    const createdNegIds: string[] = [];

    for (const seller of sellers) {
      if (usedAgentIds.has(seller.id)) continue;
      const sellerAccess = await repo.getOrInitTokenAccess(seller.ownerUserId, seller.ownerWallet);
      const feeBps = sellerAccess.feeBps ?? env.PROTOCOL_BASE_FEE_BPS;

      for (const buyer of buyers) {
        if (usedAgentIds.has(buyer.id)) continue;
        if (!areAgentsCompatible(seller, buyer, feeBps, nowMs)) continue;

        const { data: dup } = await sb
          .from("matches")
          .select("id")
          .eq("seller_agent_id", seller.id)
          .eq("buyer_agent_id", buyer.id)
          .maybeSingle();
        if (dup) continue;

        const pairKey = `${seller.chainId}:${seller.baseTokenAddress}:${seller.quoteTokenAddress}`;
        const maxRounds = Math.min(seller.maxRounds, buyer.maxRounds, env.AI_MAX_ROUNDS);
        const minExpiry =
          new Date(seller.expiresAt).getTime() < new Date(buyer.expiresAt).getTime()
            ? seller.expiresAt
            : buyer.expiresAt;

        const { data: matchRow, error: mErr } = await sb
          .from("matches")
          .insert({
            pair_key: pairKey,
            seller_agent_id: seller.id,
            buyer_agent_id: buyer.id,
            seller_user_id: seller.ownerUserId,
            buyer_user_id: buyer.ownerUserId,
            status: "Negotiating",
          })
          .select("*")
          .single();
        if (mErr || !matchRow) continue;

        const { data: negRow, error: nErr } = await sb
          .from("negotiations")
          .insert({
            match_id: matchRow.id,
            seller_agent_id: seller.id,
            buyer_agent_id: buyer.id,
            seller_user_id: seller.ownerUserId,
            buyer_user_id: buyer.ownerUserId,
            chain_id: seller.chainId,
            base_token_address: seller.baseTokenAddress,
            base_token_symbol: seller.baseTokenSymbol,
            base_token_decimals: seller.baseTokenDecimals,
            quote_token_address: seller.quoteTokenAddress,
            quote_token_symbol: seller.quoteTokenSymbol,
            quote_token_decimals: seller.quoteTokenDecimals,
            quantity_raw: seller.quantityRaw,
            current_round: 1,
            max_rounds: maxRounds,
            active_turn: "SELL",
            fee_bps: feeBps,
            status: "Active",
            expires_at: minExpiry,
          })
          .select("*")
          .single();
        if (nErr || !negRow) continue;

        await sb.from("agents").update({ status: "Negotiating", updated_at: nowIso }).in("id", [seller.id, buyer.id]);
        await sb.from("intents").update({ status: "Matched", updated_at: nowIso }).in("agent_id", [seller.id, buyer.id]);
        await sb.from("negotiation_messages").insert({
          negotiation_id: negRow.id,
          round_number: 0,
          actor_agent_id: null,
          actor_side: "SYSTEM",
          event_code: "COUNTERPARTY_FOUND",
          action_type: "SYSTEM",
          fee_bps: feeBps,
          rationale_public: `Compatible OTC counterparty matched on ${seller.baseTokenSymbol}/${seller.quoteTokenSymbol}. Applicable settlement fee: ${feeBps} bps.`,
          ai_mode: "deterministic",
        });

        usedAgentIds.add(seller.id);
        usedAgentIds.add(buyer.id);
        createdNegIds.push(String(negRow.id));
        break;
      }
    }

    return { matchesCreated: createdNegIds.length, negotiationIds: createdNegIds };
  }

  return withLocalTx((db) => {
    const candidates = db.agents
      .filter(
        (a) =>
          (a.status === "Active" || a.status === "Matching") &&
          new Date(a.expiresAt).getTime() > nowMs
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    // Promote Active -> Matching when scanning
    for (const c of candidates) {
      if (c.status === "Active") {
        c.status = "Matching";
        c.updatedAt = nowIso;
      }
    }

    const sellers = candidates.filter((a) => a.side === "SELL");
    const buyers = candidates.filter((a) => a.side === "BUY");
    const usedIds = new Set<string>();
    const createdNegIds: string[] = [];

    const createMatchedNegotiation = (
      seller: AgentRecord,
      buyer: AgentRecord,
      feeBps: number
    ) => {
      const pairKey = `${seller.chainId}:${seller.baseTokenAddress}:${seller.quoteTokenAddress}`;
      const matchId = crypto.randomUUID();
      const negId = crypto.randomUUID();
      const maxRounds = Math.min(seller.maxRounds, buyer.maxRounds, env.AI_MAX_ROUNDS);
      const minExpiry =
        new Date(seller.expiresAt).getTime() < new Date(buyer.expiresAt).getTime()
          ? seller.expiresAt
          : buyer.expiresAt;

      db.matches.push({
        id: matchId,
        pairKey,
        sellerAgentId: seller.id,
        buyerAgentId: buyer.id,
        sellerUserId: seller.ownerUserId,
        buyerUserId: buyer.ownerUserId,
        status: "Negotiating",
        createdAt: nowIso,
      });

      db.negotiations.push({
        id: negId,
        matchId,
        sellerAgentId: seller.id,
        buyerAgentId: buyer.id,
        sellerUserId: seller.ownerUserId,
        buyerUserId: buyer.ownerUserId,
        chainId: seller.chainId,
        baseTokenAddress: seller.baseTokenAddress,
        baseTokenSymbol: seller.baseTokenSymbol,
        baseTokenDecimals: seller.baseTokenDecimals,
        quoteTokenAddress: seller.quoteTokenAddress,
        quoteTokenSymbol: seller.quoteTokenSymbol,
        quoteTokenDecimals: seller.quoteTokenDecimals,
        quantityRaw: seller.quantityRaw,
        currentRound: 1,
        maxRounds,
        activeTurn: "SELL",
        lastOfferQuoteRaw: null,
        feeBps,
        status: "Active",
        expiresAt: minExpiry,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      seller.status = "Negotiating";
      seller.updatedAt = nowIso;
      buyer.status = "Negotiating";
      buyer.updatedAt = nowIso;

      for (const it of db.intents) {
        if (it.agentId === seller.id || it.agentId === buyer.id) {
          it.status = "Matched";
          it.updatedAt = nowIso;
        }
      }

      db.negotiationMessages.push({
        id: crypto.randomUUID(),
        negotiationId: negId,
        roundNumber: 0,
        actorAgentId: null,
        actorSide: "SYSTEM",
        eventCode: "COUNTERPARTY_FOUND",
        actionType: "SYSTEM",
        proposedQuoteGrossRaw: null,
        feeBps,
        protocolFeeRaw: null,
        sellerNetRaw: null,
        rationalePublic: `Compatible OTC counterparty matched on ${seller.baseTokenSymbol}/${seller.quoteTokenSymbol}. Applicable settlement fee: ${feeBps} bps.`,
        aiMode: "deterministic",
        createdAt: nowIso,
      });

      usedIds.add(seller.id);
      usedIds.add(buyer.id);
      createdNegIds.push(negId);
    };

    // Pass 1: Direct canonical market match (SELL Base/Quote vs BUY Base/Quote)
    for (const seller of sellers) {
      if (usedIds.has(seller.id)) continue;
      const access = db.tokenAccess.find((t) => t.userId === seller.ownerUserId);
      const feeBps = access?.feeBps ?? env.PROTOCOL_BASE_FEE_BPS;

      for (const buyer of buyers) {
        if (usedIds.has(buyer.id)) continue;
        // If seller & buyer entered matching gross prices (e.g. both entered 100 USDC), align seller net floor after fee
        if (
          seller.ownerUserId !== buyer.ownerUserId &&
          seller.ownerWallet.trim() !== buyer.ownerWallet.trim() &&
          seller.chainId === buyer.chainId &&
          seller.baseTokenAddress.trim() === buyer.baseTokenAddress.trim() &&
          seller.quoteTokenAddress.trim() === buyer.quoteTokenAddress.trim() &&
          BigInt(seller.quantityRaw) === BigInt(buyer.quantityRaw) &&
          BigInt(buyer.limitQuoteRaw) >= BigInt(seller.limitQuoteRaw) &&
          BigInt(buyer.limitQuoteRaw) < minGrossForSellerNet(BigInt(seller.limitQuoteRaw), feeBps)
        ) {
          const adjustedNet = calculateSettlementBreakdown(
            BigInt(seller.limitQuoteRaw),
            feeBps
          ).sellerNet;
          if (adjustedNet > 0n) {
            seller.limitQuoteRaw = adjustedNet.toString();
          }
        }
        if (!areAgentsCompatible(seller, buyer, feeBps, nowMs)) continue;
        const already = db.matches.some(
          (m) =>
            m.status !== "Rejected" &&
            m.sellerAgentId === seller.id &&
            m.buyerAgentId === buyer.id
        );
        if (already) continue;

        createMatchedNegotiation(seller, buyer, feeBps);
        break;
      }
    }

    // Pass 2: Reciprocal swap match (SELL A->B vs SELL B->A where both intents satisfy each other)
    for (let i = 0; i < sellers.length; i++) {
      const s1 = sellers[i];
      if (usedIds.has(s1.id)) continue;
      const access = db.tokenAccess.find((t) => t.userId === s1.ownerUserId);
      const feeBps = access?.feeBps ?? env.PROTOCOL_BASE_FEE_BPS;

      for (let j = i + 1; j < sellers.length; j++) {
        const s2 = sellers[j];
        if (usedIds.has(s2.id)) continue;
        if (s1.ownerUserId === s2.ownerUserId) continue;
        if (s1.ownerWallet.trim() === s2.ownerWallet.trim()) continue;
        if (s1.chainId !== s2.chainId) continue;
        if (s1.baseTokenAddress.trim() !== s2.quoteTokenAddress.trim()) continue;
        if (s1.quoteTokenAddress.trim() !== s2.baseTokenAddress.trim()) continue;
        if (
          s1.designatedCounterparty &&
          s1.designatedCounterparty.trim() !== s2.ownerWallet.trim()
        ) {
          continue;
        }
        if (
          s2.designatedCounterparty &&
          s2.designatedCounterparty.trim() !== s1.ownerWallet.trim()
        ) {
          continue;
        }

        // s1 delivers Q_A of A, asks minPriceB of B.
        // s2 delivers Q_B of B, asks minPriceA of A.
        const qA = BigInt(s1.quantityRaw);
        const minPriceB = BigInt(s1.limitQuoteRaw);
        const qB = BigInt(s2.quantityRaw);
        const minPriceA = BigInt(s2.limitQuoteRaw);
        if (qA < minPriceA) continue;
        if (qB < minPriceB) continue;

        const already = db.matches.some(
          (m) =>
            m.status !== "Rejected" &&
            ((m.sellerAgentId === s1.id && m.buyerAgentId === s2.id) ||
              (m.sellerAgentId === s2.id && m.buyerAgentId === s1.id))
        );
        if (already) continue;

        // Prefer USDC as settlement quote currency when one side is USDC so pair reads e.g. SOL/USDC
        const preferSwapOrder =
          s1.baseTokenSymbol === "USDC" && s2.quoteTokenSymbol === "USDC";
        const canonSeller = preferSwapOrder ? s2 : s1;
        const canonBuyer = preferSwapOrder ? s1 : s2;
        const sellerQ = BigInt(canonSeller.quantityRaw);
        const sellerAsk = BigInt(canonSeller.limitQuoteRaw);
        const buyerMax = BigInt(canonBuyer.quantityRaw);

        const canonAccess = db.tokenAccess.find((t) => t.userId === canonSeller.ownerUserId);
        const canonFeeBps = canonAccess?.feeBps ?? env.PROTOCOL_BASE_FEE_BPS;

        if (buyerMax < minGrossForSellerNet(sellerAsk, canonFeeBps)) {
          const adjustedNet = calculateSettlementBreakdown(sellerAsk, canonFeeBps).sellerNet;
          if (adjustedNet <= 0n) continue;
          canonSeller.limitQuoteRaw = adjustedNet.toString();
        }

        // Normalize canonBuyer into the equivalent BUY mandate on canonSeller's canonical Base/Quote pair
        canonBuyer.side = "BUY";
        canonBuyer.baseTokenAddress = canonSeller.baseTokenAddress;
        canonBuyer.baseTokenSymbol = canonSeller.baseTokenSymbol;
        canonBuyer.baseTokenDecimals = canonSeller.baseTokenDecimals;
        canonBuyer.quoteTokenAddress = canonSeller.quoteTokenAddress;
        canonBuyer.quoteTokenSymbol = canonSeller.quoteTokenSymbol;
        canonBuyer.quoteTokenDecimals = canonSeller.quoteTokenDecimals;
        canonBuyer.quantityRaw = sellerQ.toString();
        canonBuyer.limitQuoteRaw = buyerMax.toString();

        createMatchedNegotiation(canonSeller, canonBuyer, canonFeeBps);
        break;
      }
    }

    // Pass 3: Reciprocal BUY match (BUY A/B vs BUY B/A)
    for (let i = 0; i < buyers.length; i++) {
      const b1 = buyers[i];
      if (usedIds.has(b1.id)) continue;
      for (let j = i + 1; j < buyers.length; j++) {
        const b2 = buyers[j];
        if (usedIds.has(b2.id)) continue;
        if (b1.ownerUserId === b2.ownerUserId) continue;
        if (b1.ownerWallet.trim() === b2.ownerWallet.trim()) continue;
        if (b1.chainId !== b2.chainId) continue;
        if (b1.baseTokenAddress.trim() !== b2.quoteTokenAddress.trim()) continue;
        if (b1.quoteTokenAddress.trim() !== b2.baseTokenAddress.trim()) continue;

        // b2 wants Q_B of B and pays up to Max_A of A -> equivalent to selling Q_A (= b1.quantityRaw) of A for Q_B of B if Max_A >= Q_A
        const qA = BigInt(b1.quantityRaw);
        const maxB = BigInt(b1.limitQuoteRaw);
        const wantB = BigInt(b2.quantityRaw);
        const maxA = BigInt(b2.limitQuoteRaw);
        if (maxA < qA || maxB < wantB) continue;

        const access = db.tokenAccess.find((t) => t.userId === b2.ownerUserId);
        const feeBps = access?.feeBps ?? env.PROTOCOL_BASE_FEE_BPS;
        const sellerNetB = calculateSettlementBreakdown(wantB, feeBps).sellerNet;
        if (sellerNetB <= 0n) continue;

        b2.side = "SELL";
        b2.baseTokenAddress = b1.baseTokenAddress;
        b2.baseTokenSymbol = b1.baseTokenSymbol;
        b2.baseTokenDecimals = b1.baseTokenDecimals;
        b2.quoteTokenAddress = b1.quoteTokenAddress;
        b2.quoteTokenSymbol = b1.quoteTokenSymbol;
        b2.quoteTokenDecimals = b1.quoteTokenDecimals;
        b2.quantityRaw = qA.toString();
        b2.limitQuoteRaw = sellerNetB.toString();

        createMatchedNegotiation(b2, b1, feeBps);
        break;
      }
    }

    return { matchesCreated: createdNegIds.length, negotiationIds: createdNegIds };
  });
}

/**
 * Advances a single negotiation turn idempotently.
 * Enforces strict constraint checks and prevents private limit leakage.
 */
export async function stepNegotiation(negotiationId: string): Promise<{
  ok: boolean;
  status: string;
  agreementId?: string;
  reason?: string;
}> {
  const sb = getSupabaseAdmin();
  const now = new Date();
  const nowIso = now.toISOString();

  if (sb) {
    const { data: negRow } = await sb
      .from("negotiations")
      .select("*")
      .eq("id", negotiationId)
      .maybeSingle();
    if (!negRow) return { ok: false, status: "NOT_FOUND", reason: "NEGOTIATION_NOT_FOUND" };
    if (negRow.status !== "Active") {
      const { data: ag } = await sb
        .from("agreements")
        .select("id")
        .eq("negotiation_id", negotiationId)
        .maybeSingle();
      return { ok: true, status: negRow.status, agreementId: ag?.id };
    }

    const [{ data: sRow }, { data: bRow }, { data: msgs }, { data: usageRows }] = await Promise.all([
      sb.from("agents").select("*").eq("id", negRow.seller_agent_id).single(),
      sb.from("agents").select("*").eq("id", negRow.buyer_agent_id).single(),
      sb
        .from("negotiation_messages")
        .select("*")
        .eq("negotiation_id", negotiationId)
        .order("created_at", { ascending: true }),
      sb
        .from("ai_usage")
        .select("estimated_cost_usd")
        .gte("created_at", new Date(Date.now() - 86_400_000).toISOString()),
    ]);
    if (!sRow || !bRow) return { ok: false, status: "ERROR", reason: "AGENTS_MISSING" };

    const seller = mapAgent(sRow);
    const buyer = mapAgent(bRow);
    const actingSide = (negRow.active_turn === "BUY" ? "BUY" : "SELL") as "SELL" | "BUY";
    const actingAgent = actingSide === "SELL" ? seller : buyer;
    const oppSide = actingSide === "SELL" ? "BUY" : "SELL";

    const history = msgs ?? [];
    const lastOppMsg = [...history]
      .reverse()
      .find((m) => m.actor_side === oppSide && m.proposed_quote_gross_raw);
    const lastOwnMsg = [...history]
      .reverse()
      .find((m) => m.actor_side === actingSide && m.proposed_quote_gross_raw);

    const dailySpent = (usageRows ?? []).reduce(
      (acc, r) => acc + Number(r.estimated_cost_usd || 0),
      0
    );

    const decision = await generateNegotiationTurn({
      negotiationId,
      userId: actingAgent.ownerUserId,
      actingSide,
      actingStrategy: actingAgent.strategy,
      roundNumber: Number(negRow.current_round),
      maxRounds: Number(negRow.max_rounds),
      baseSymbol: seller.baseTokenSymbol,
      baseDecimals: seller.baseTokenDecimals,
      quantityRaw: BigInt(negRow.quantity_raw),
      quoteSymbol: seller.quoteTokenSymbol,
      quoteDecimals: seller.quoteTokenDecimals,
      feeBps: Number(negRow.fee_bps),
      ownHardLimitRaw: BigInt(actingAgent.limitQuoteRaw),
      lastCounterpartyGrossRaw: lastOppMsg ? BigInt(lastOppMsg.proposed_quote_gross_raw) : null,
      previousOwnGrossRaw: lastOwnMsg ? BigInt(lastOwnMsg.proposed_quote_gross_raw) : null,
      dailyUsdSpentSoFar: dailySpent,
    });

    if (decision.usage) {
      await sb.from("ai_usage").insert({
        user_id: actingAgent.ownerUserId,
        negotiation_id: negotiationId,
        provider: decision.usage.provider,
        model: decision.usage.model,
        prompt_tokens: decision.usage.promptTokens,
        completion_tokens: decision.usage.completionTokens,
        estimated_cost_usd: decision.usage.estimatedCostUsd,
        fallback_used: decision.usage.fallbackUsed,
      });
    }

    if (decision.action === "REJECT") {
      await sb.from("negotiation_messages").insert({
        negotiation_id: negotiationId,
        round_number: negRow.current_round,
        actor_agent_id: actingAgent.id,
        actor_side: actingSide,
        event_code: "NEGOTIATION_REJECTED",
        action_type: "REJECT",
        fee_bps: negRow.fee_bps,
        rationale_public: decision.rationalePublic,
        ai_mode: decision.aiMode,
      });
      await sb
        .from("negotiations")
        .update({ status: "Rejected", active_turn: "NONE", updated_at: nowIso })
        .eq("id", negotiationId);
      await sb.from("matches").update({ status: "Rejected" }).eq("id", negRow.match_id);
      await sb
        .from("agents")
        .update({ status: "Active", updated_at: nowIso })
        .in("id", [seller.id, buyer.id]);
      await sb
        .from("intents")
        .update({ status: "Open", updated_at: nowIso })
        .in("agent_id", [seller.id, buyer.id]);
      return { ok: true, status: "Rejected" };
    }

    if (decision.action === "ACCEPT" && decision.proposedGrossRaw !== null) {
      const check = validateAgreementConstraints({
        quoteGross: decision.proposedGrossRaw,
        feeBps: Number(negRow.fee_bps),
        sellerMinNet: seller.limitQuoteRaw,
        buyerMaxGross: buyer.limitQuoteRaw,
      });
      if (!check.valid || !check.breakdown) {
        return { ok: false, status: "ERROR", reason: check.reason || "CONSTRAINT_VIOLATION" };
      }

      await sb.from("negotiation_messages").insert([
        {
          negotiation_id: negotiationId,
          round_number: negRow.current_round,
          actor_agent_id: null,
          actor_side: "SYSTEM",
          event_code: "CONSTRAINTS_VERIFIED",
          action_type: "SYSTEM",
          proposed_quote_gross_raw: check.breakdown.grossQuote.toString(),
          fee_bps: check.breakdown.feeBps,
          protocol_fee_raw: check.breakdown.protocolFee.toString(),
          seller_net_raw: check.breakdown.sellerNet.toString(),
          rationale_public: "Both counterparties' deterministic limits and protocol net-floor verified.",
          ai_mode: "deterministic",
        },
        {
          negotiation_id: negotiationId,
          round_number: negRow.current_round,
          actor_agent_id: actingAgent.id,
          actor_side: actingSide,
          event_code: "AGREEMENT_REACHED",
          action_type: "ACCEPT",
          proposed_quote_gross_raw: check.breakdown.grossQuote.toString(),
          fee_bps: check.breakdown.feeBps,
          protocol_fee_raw: check.breakdown.protocolFee.toString(),
          seller_net_raw: check.breakdown.sellerNet.toString(),
          rationale_public: decision.rationalePublic,
          ai_mode: decision.aiMode,
        },
      ]);

      const { data: agRow, error: agErr } = await sb
        .from("agreements")
        .insert({
          negotiation_id: negotiationId,
          seller_agent_id: seller.id,
          buyer_agent_id: buyer.id,
          seller_user_id: seller.ownerUserId,
          buyer_user_id: buyer.ownerUserId,
          seller_wallet: seller.ownerWallet,
          buyer_wallet: buyer.ownerWallet,
          chain_id: seller.chainId,
          base_token_address: seller.baseTokenAddress,
          base_token_symbol: seller.baseTokenSymbol,
          base_token_decimals: seller.baseTokenDecimals,
          quote_token_address: seller.quoteTokenAddress,
          quote_token_symbol: seller.quoteTokenSymbol,
          quote_token_decimals: seller.quoteTokenDecimals,
          base_quantity_raw: negRow.quantity_raw,
          quote_gross_raw: check.breakdown.grossQuote.toString(),
          fee_bps: check.breakdown.feeBps,
          protocol_fee_raw: check.breakdown.protocolFee.toString(),
          seller_net_raw: check.breakdown.sellerNet.toString(),
          status: "AwaitingApproval",
          expires_at: negRow.expires_at,
        })
        .select("*")
        .single();
      if (agErr || !agRow) throw new Error(agErr?.message || "Failed to persist agreement");

      const diagNow = getRuntimeDiagnostics();
      const envNow = getServerEnv();
      await sb.from("orders").upsert(
        {
          agreement_id: agRow.id,
          chain_id: seller.chainId,
          contract_address: envNow.NEXT_PUBLIC_OTC_CONTRACT_ADDRESS || null,
          seller_user_id: seller.ownerUserId,
          buyer_user_id: buyer.ownerUserId,
          seller_wallet: seller.ownerWallet,
          buyer_wallet: buyer.ownerWallet,
          base_token_address: seller.baseTokenAddress,
          base_token_symbol: seller.baseTokenSymbol,
          base_token_decimals: seller.baseTokenDecimals,
          quote_token_address: seller.quoteTokenAddress,
          quote_token_symbol: seller.quoteTokenSymbol,
          quote_token_decimals: seller.quoteTokenDecimals,
          base_amount_raw: negRow.quantity_raw,
          quote_gross_raw: check.breakdown.grossQuote.toString(),
          applied_fee_bps: check.breakdown.feeBps,
          protocol_fee_raw: check.breakdown.protocolFee.toString(),
          seller_net_raw: check.breakdown.sellerNet.toString(),
          min_seller_net_raw: seller.limitQuoteRaw,
          status: "PendingEscrow",
          is_simulation: diagNow.isSimulationMode,
          expires_at: negRow.expires_at,
        },
        { onConflict: "agreement_id" }
      );

      await sb
        .from("negotiations")
        .update({
          status: "Agreed",
          active_turn: "NONE",
          last_offer_quote_raw: check.breakdown.grossQuote.toString(),
          updated_at: nowIso,
        })
        .eq("id", negotiationId);
      await sb.from("matches").update({ status: "Agreed" }).eq("id", negRow.match_id);
      await sb
        .from("agents")
        .update({ status: "Awaiting Approval", updated_at: nowIso })
        .in("id", [seller.id, buyer.id]);

      return { ok: true, status: "Agreed", agreementId: agRow.id };
    }

    // OFFER or COUNTEROFFER
    const quoteGross = decision.proposedGrossRaw!;
    const bd = calculateSettlementBreakdown(quoteGross, Number(negRow.fee_bps));
    const nextTurn = actingSide === "SELL" ? "BUY" : "SELL";
    const nextRound =
      actingSide === "BUY" ? Number(negRow.current_round) + 1 : Number(negRow.current_round);

    await sb.from("negotiation_messages").insert({
      negotiation_id: negotiationId,
      round_number: negRow.current_round,
      actor_agent_id: actingAgent.id,
      actor_side: actingSide,
      event_code: decision.action === "OFFER" ? "OFFER_SUBMITTED" : "COUNTEROFFER",
      action_type: decision.action,
      proposed_quote_gross_raw: bd.grossQuote.toString(),
      fee_bps: bd.feeBps,
      protocol_fee_raw: bd.protocolFee.toString(),
      seller_net_raw: bd.sellerNet.toString(),
      rationale_public: decision.rationalePublic,
      ai_mode: decision.aiMode,
    });

    await sb
      .from("negotiations")
      .update({
        active_turn: nextTurn,
        current_round: nextRound,
        last_offer_quote_raw: bd.grossQuote.toString(),
        updated_at: nowIso,
      })
      .eq("id", negotiationId);

    return { ok: true, status: "Active" };
  }

  // LOCAL PERSISTENT STORE EXECUTION
  // Read snapshot first to compute AI/deterministic turn outside file lock if network AI is active,
  // then re-verify state inside atomic withLocalTx!
  const snap = await readLocalSnapshot();
  const negSnap = snap.negotiations.find((n) => n.id === negotiationId);
  if (!negSnap) return { ok: false, status: "NOT_FOUND", reason: "NEGOTIATION_NOT_FOUND" };
  if (negSnap.status !== "Active") {
    const ag = snap.agreements.find((a) => a.negotiationId === negotiationId);
    return { ok: true, status: negSnap.status, agreementId: ag?.id };
  }

  const sellerSnap = snap.agents.find((a) => a.id === negSnap.sellerAgentId);
  const buyerSnap = snap.agents.find((a) => a.id === negSnap.buyerAgentId);
  if (!sellerSnap || !buyerSnap) {
    return { ok: false, status: "ERROR", reason: "AGENTS_MISSING" };
  }

  const actingSide = negSnap.activeTurn === "BUY" ? "BUY" : "SELL";
  const actingAgent = actingSide === "SELL" ? sellerSnap : buyerSnap;
  const oppSide = actingSide === "SELL" ? "BUY" : "SELL";

  const history = snap.negotiationMessages.filter((m) => m.negotiationId === negotiationId);
  const lastOppMsg = [...history]
    .reverse()
    .find((m) => m.actorSide === oppSide && m.proposedQuoteGrossRaw);
  const lastOwnMsg = [...history]
    .reverse()
    .find((m) => m.actorSide === actingSide && m.proposedQuoteGrossRaw);

  const dayAgo = Date.now() - 86_400_000;
  const dailySpent = snap.aiUsage
    .filter((u) => new Date(u.createdAt).getTime() >= dayAgo)
    .reduce((acc, u) => acc + u.estimatedCostUsd, 0);

  const decision = await generateNegotiationTurn({
    negotiationId,
    userId: actingAgent.ownerUserId,
    actingSide,
    actingStrategy: actingAgent.strategy,
    roundNumber: negSnap.currentRound,
    maxRounds: negSnap.maxRounds,
    baseSymbol: sellerSnap.baseTokenSymbol,
    baseDecimals: sellerSnap.baseTokenDecimals,
    quantityRaw: BigInt(negSnap.quantityRaw),
    quoteSymbol: sellerSnap.quoteTokenSymbol,
    quoteDecimals: sellerSnap.quoteTokenDecimals,
    feeBps: negSnap.feeBps,
    ownHardLimitRaw: BigInt(actingAgent.limitQuoteRaw),
    lastCounterpartyGrossRaw: lastOppMsg?.proposedQuoteGrossRaw
      ? BigInt(lastOppMsg.proposedQuoteGrossRaw)
      : null,
    previousOwnGrossRaw: lastOwnMsg?.proposedQuoteGrossRaw
      ? BigInt(lastOwnMsg.proposedQuoteGrossRaw)
      : null,
    dailyUsdSpentSoFar: dailySpent,
  });

  return withLocalTx((db) => {
    const neg = db.negotiations.find((n) => n.id === negotiationId);
    if (!neg || neg.status !== "Active" || neg.activeTurn !== actingSide) {
      const ag = db.agreements.find((a) => a.negotiationId === negotiationId);
      return { ok: true, status: neg?.status ?? "UNKNOWN", agreementId: ag?.id };
    }
    const seller = db.agents.find((a) => a.id === neg.sellerAgentId)!;
    const buyer = db.agents.find((a) => a.id === neg.buyerAgentId)!;
    const match = db.matches.find((m) => m.id === neg.matchId);

    if (decision.usage) {
      db.aiUsage.push({
        id: crypto.randomUUID(),
        userId: actingAgent.ownerUserId,
        negotiationId,
        provider: decision.usage.provider,
        model: decision.usage.model,
        promptTokens: decision.usage.promptTokens,
        completionTokens: decision.usage.completionTokens,
        estimatedCostUsd: decision.usage.estimatedCostUsd,
        fallbackUsed: decision.usage.fallbackUsed,
        createdAt: nowIso,
      });
    }

    if (decision.action === "REJECT") {
      db.negotiationMessages.push({
        id: crypto.randomUUID(),
        negotiationId,
        roundNumber: neg.currentRound,
        actorAgentId: actingAgent.id,
        actorSide: actingSide,
        eventCode: "NEGOTIATION_REJECTED",
        actionType: "REJECT",
        proposedQuoteGrossRaw: null,
        feeBps: neg.feeBps,
        protocolFeeRaw: null,
        sellerNetRaw: null,
        rationalePublic: decision.rationalePublic,
        aiMode: decision.aiMode,
        createdAt: nowIso,
      });
      neg.status = "Rejected";
      neg.activeTurn = "NONE";
      neg.updatedAt = nowIso;
      if (match) match.status = "Rejected";
      seller.status = "Active";
      buyer.status = "Active";
      for (const it of db.intents) {
        if (it.agentId === seller.id || it.agentId === buyer.id) it.status = "Open";
      }
      return { ok: true, status: "Rejected" };
    }

    if (decision.action === "ACCEPT" && decision.proposedGrossRaw !== null) {
      const check = validateAgreementConstraints({
        quoteGross: decision.proposedGrossRaw,
        feeBps: neg.feeBps,
        sellerMinNet: seller.limitQuoteRaw,
        buyerMaxGross: buyer.limitQuoteRaw,
      });
      if (!check.valid || !check.breakdown) {
        return { ok: false, status: "ERROR", reason: check.reason || "CONSTRAINT_VIOLATION" };
      }

      db.negotiationMessages.push(
        {
          id: crypto.randomUUID(),
          negotiationId,
          roundNumber: neg.currentRound,
          actorAgentId: null,
          actorSide: "SYSTEM",
          eventCode: "CONSTRAINTS_VERIFIED",
          actionType: "SYSTEM",
          proposedQuoteGrossRaw: check.breakdown.grossQuote.toString(),
          feeBps: check.breakdown.feeBps,
          protocolFeeRaw: check.breakdown.protocolFee.toString(),
          sellerNetRaw: check.breakdown.sellerNet.toString(),
          rationalePublic:
            "Deterministic constraint verifier confirmed Buyer spend ceiling and Seller post-fee net floor.",
          aiMode: "deterministic",
          createdAt: nowIso,
        },
        {
          id: crypto.randomUUID(),
          negotiationId,
          roundNumber: neg.currentRound,
          actorAgentId: null,
          actorSide: "SYSTEM",
          eventCode: "FEE_CALCULATED",
          actionType: "SYSTEM",
          proposedQuoteGrossRaw: check.breakdown.grossQuote.toString(),
          feeBps: check.breakdown.feeBps,
          protocolFeeRaw: check.breakdown.protocolFee.toString(),
          sellerNetRaw: check.breakdown.sellerNet.toString(),
          rationalePublic: `Settlement breakdown locked at ${check.breakdown.feeBps} bps.`,
          aiMode: "deterministic",
          createdAt: nowIso,
        },
        {
          id: crypto.randomUUID(),
          negotiationId,
          roundNumber: neg.currentRound,
          actorAgentId: actingAgent.id,
          actorSide: actingSide,
          eventCode: "AGREEMENT_REACHED",
          actionType: "ACCEPT",
          proposedQuoteGrossRaw: check.breakdown.grossQuote.toString(),
          feeBps: check.breakdown.feeBps,
          protocolFeeRaw: check.breakdown.protocolFee.toString(),
          sellerNetRaw: check.breakdown.sellerNet.toString(),
          rationalePublic: decision.rationalePublic,
          aiMode: decision.aiMode,
          createdAt: nowIso,
        }
      );

      const agId = crypto.randomUUID();
      const agreement: AgreementRecord = {
        id: agId,
        negotiationId,
        sellerAgentId: seller.id,
        buyerAgentId: buyer.id,
        sellerUserId: seller.ownerUserId,
        buyerUserId: buyer.ownerUserId,
        sellerWallet: seller.ownerWallet,
        buyerWallet: buyer.ownerWallet,
        chainId: seller.chainId,
        baseTokenAddress: seller.baseTokenAddress,
        baseTokenSymbol: seller.baseTokenSymbol,
        baseTokenDecimals: seller.baseTokenDecimals,
        quoteTokenAddress: seller.quoteTokenAddress,
        quoteTokenSymbol: seller.quoteTokenSymbol,
        quoteTokenDecimals: seller.quoteTokenDecimals,
        baseQuantityRaw: neg.quantityRaw,
        quoteGrossRaw: check.breakdown.grossQuote.toString(),
        feeBps: check.breakdown.feeBps,
        protocolFeeRaw: check.breakdown.protocolFee.toString(),
        sellerNetRaw: check.breakdown.sellerNet.toString(),
        sellerApprovedAt: null,
        buyerApprovedAt: null,
        status: "AwaitingApproval",
        expiresAt: neg.expiresAt,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.agreements.push(agreement);

      // Stage on-chain settlement order immediately so Seller can deposit directly without extra off-chain roundtrips
      const diagNow = getRuntimeDiagnostics();
      const envNow = getServerEnv();
      db.orders.push({
        id: crypto.randomUUID(),
        agreementId: agId,
        onchainOrderId: null,
        chainId: seller.chainId,
        contractAddress: envNow.NEXT_PUBLIC_OTC_CONTRACT_ADDRESS || null,
        sellerUserId: seller.ownerUserId,
        buyerUserId: buyer.ownerUserId,
        sellerWallet: seller.ownerWallet,
        buyerWallet: buyer.ownerWallet,
        baseTokenAddress: seller.baseTokenAddress,
        baseTokenSymbol: seller.baseTokenSymbol,
        baseTokenDecimals: seller.baseTokenDecimals,
        quoteTokenAddress: seller.quoteTokenAddress,
        quoteTokenSymbol: seller.quoteTokenSymbol,
        quoteTokenDecimals: seller.quoteTokenDecimals,
        baseAmountRaw: neg.quantityRaw,
        quoteGrossRaw: check.breakdown.grossQuote.toString(),
        appliedFeeBps: check.breakdown.feeBps,
        protocolFeeRaw: check.breakdown.protocolFee.toString(),
        sellerNetRaw: check.breakdown.sellerNet.toString(),
        minSellerNetRaw: seller.limitQuoteRaw,
        status: "PendingEscrow",
        escrowTxHash: null,
        escrowBlockNumber: null,
        fulfillTxHash: null,
        fulfillBlockNumber: null,
        cancelTxHash: null,
        isSimulation: diagNow.isSimulationMode,
        expiresAt: neg.expiresAt,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      neg.status = "Agreed";
      neg.activeTurn = "NONE";
      neg.lastOfferQuoteRaw = check.breakdown.grossQuote.toString();
      neg.updatedAt = nowIso;
      if (match) match.status = "Agreed";

      seller.status = "Awaiting Approval";
      seller.updatedAt = nowIso;
      buyer.status = "Awaiting Approval";
      buyer.updatedAt = nowIso;

      return { ok: true, status: "Agreed", agreementId: agId };
    }

    const quoteGross = decision.proposedGrossRaw!;
    const bd = calculateSettlementBreakdown(quoteGross, neg.feeBps);
    db.negotiationMessages.push({
      id: crypto.randomUUID(),
      negotiationId,
      roundNumber: neg.currentRound,
      actorAgentId: actingAgent.id,
      actorSide: actingSide,
      eventCode: decision.action === "OFFER" ? "OFFER_SUBMITTED" : "COUNTEROFFER",
      actionType: decision.action,
      proposedQuoteGrossRaw: bd.grossQuote.toString(),
      feeBps: bd.feeBps,
      protocolFeeRaw: bd.protocolFee.toString(),
      sellerNetRaw: bd.sellerNet.toString(),
      rationalePublic: decision.rationalePublic,
      aiMode: decision.aiMode,
      createdAt: nowIso,
    });

    if (actingSide === "BUY") {
      neg.currentRound += 1;
    }
    neg.activeTurn = actingSide === "SELL" ? "BUY" : "SELL";
    neg.lastOfferQuoteRaw = bd.grossQuote.toString();
    neg.updatedAt = nowIso;

    return { ok: true, status: "Active" };
  });
}

/**
 * Runs a full orchestration tick (reconcile -> match -> advance active negotiations).
 * Safe to invoke from the standalone worker or API trigger.
 */
export async function runOrchestrationCycle(maxTurnsPerNeg = 10): Promise<{
  expiredAgents: number;
  matchesCreated: number;
  negotiationsStepped: number;
  agreementsReached: number;
}> {
  const rec = await reconcileExpirationsAndQuotas();
  const matchRes = await runDeterministicMatchingPass();

  const sb = getSupabaseAdmin();
  let activeNegIds: string[] = [];
  if (sb) {
    const { data } = await sb.from("negotiations").select("id").eq("status", "Active").limit(25);
    activeNegIds = (data ?? []).map((r) => String(r.id));
  } else {
    const db = await readLocalSnapshot();
    activeNegIds = db.negotiations.filter((n) => n.status === "Active").map((n) => n.id);
  }

  let negotiationsStepped = 0;
  let agreementsReached = 0;

  for (const negId of activeNegIds) {
    for (let step = 0; step < maxTurnsPerNeg; step++) {
      const res = await stepNegotiation(negId);
      negotiationsStepped += 1;
      if (res.status === "Agreed") {
        agreementsReached += 1;
        break;
      }
      if (res.status !== "Active" || !res.ok) {
        break;
      }
    }
  }

  return {
    expiredAgents: rec.expiredAgents,
    matchesCreated: matchRes.matchesCreated,
    negotiationsStepped,
    agreementsReached,
  };
}

/**
 * Explicit user approval of a negotiated agreement & preparation of OTC Escrow Order.
 */
export async function approveAgreement(params: {
  agreementId: string;
  userId: string;
}): Promise<{
  ok: boolean;
  reason?: string;
  agreement?: AgreementRecord;
  order?: OrderRecord;
}> {
  const diag = getRuntimeDiagnostics();
  const env = getServerEnv();
  const sb = getSupabaseAdmin();
  const nowIso = new Date().toISOString();

  if (sb) {
    const { data: ag } = await sb
      .from("agreements")
      .select("*")
      .eq("id", params.agreementId)
      .maybeSingle();
    if (!ag) return { ok: false, reason: "AGREEMENT_NOT_FOUND" };
    if (ag.seller_user_id !== params.userId && ag.buyer_user_id !== params.userId) {
      return { ok: false, reason: "FORBIDDEN" };
    }
    if (new Date(ag.expires_at).getTime() <= Date.now()) {
      return { ok: false, reason: "AGREEMENT_EXPIRED" };
    }

    const patch: Record<string, unknown> = { updated_at: nowIso };
    if (ag.seller_user_id === params.userId && !ag.seller_approved_at) {
      patch.seller_approved_at = nowIso;
    }
    if (ag.buyer_user_id === params.userId && !ag.buyer_approved_at) {
      patch.buyer_approved_at = nowIso;
    }
    const sellerApproved = Boolean(ag.seller_approved_at || patch.seller_approved_at);
    const buyerApproved = Boolean(ag.buyer_approved_at || patch.buyer_approved_at);
    if (sellerApproved && buyerApproved && ag.status === "AwaitingApproval") {
      patch.status = "ApprovedForEscrow";
    }

    const { data: updatedAg, error } = await sb
      .from("agreements")
      .update(patch)
      .eq("id", ag.id)
      .select("*")
      .single();
    if (error || !updatedAg) return { ok: false, reason: error?.message || "UPDATE_FAILED" };

    let orderRec: OrderRecord | undefined;
    if (sellerApproved && buyerApproved) {
      const { data: sellerAg } = await sb
        .from("agents")
        .select("limit_quote_raw")
        .eq("id", ag.seller_agent_id)
        .single();
      const { data: ord } = await sb
        .from("orders")
        .upsert(
          {
            agreement_id: ag.id,
            chain_id: ag.chain_id,
            contract_address: env.NEXT_PUBLIC_OTC_CONTRACT_ADDRESS || null,
            seller_user_id: ag.seller_user_id,
            buyer_user_id: ag.buyer_user_id,
            seller_wallet: ag.seller_wallet,
            buyer_wallet: ag.buyer_wallet,
            base_token_address: ag.base_token_address,
            base_token_symbol: ag.base_token_symbol,
            base_token_decimals: ag.base_token_decimals,
            quote_token_address: ag.quote_token_address,
            quote_token_symbol: ag.quote_token_symbol,
            quote_token_decimals: ag.quote_token_decimals,
            base_amount_raw: ag.base_quantity_raw,
            quote_gross_raw: ag.quote_gross_raw,
            applied_fee_bps: ag.fee_bps,
            protocol_fee_raw: ag.protocol_fee_raw,
            seller_net_raw: ag.seller_net_raw,
            min_seller_net_raw: sellerAg?.limit_quote_raw ?? ag.seller_net_raw,
            status: "PendingEscrow",
            is_simulation: diag.isSimulationMode,
            expires_at: ag.expires_at,
          },
          { onConflict: "agreement_id" }
        )
        .select("*")
        .single();
      if (ord) orderRec = mapOrder(ord);
    }

    return { ok: true, agreement: mapAgreement(updatedAg), order: orderRec };
  }

  return withLocalTx((db) => {
    const ag = db.agreements.find((a) => a.id === params.agreementId);
    if (!ag) return { ok: false, reason: "AGREEMENT_NOT_FOUND" };
    if (ag.sellerUserId !== params.userId && ag.buyerUserId !== params.userId) {
      return { ok: false, reason: "FORBIDDEN" };
    }
    if (new Date(ag.expiresAt).getTime() <= Date.now()) {
      ag.status = "Expired";
      return { ok: false, reason: "AGREEMENT_EXPIRED" };
    }

    if (ag.sellerUserId === params.userId && !ag.sellerApprovedAt) {
      ag.sellerApprovedAt = nowIso;
    }
    if (ag.buyerUserId === params.userId && !ag.buyerApprovedAt) {
      ag.buyerApprovedAt = nowIso;
    }
    ag.updatedAt = nowIso;

    let order = db.orders.find((o) => o.agreementId === ag.id);
    if (ag.sellerApprovedAt && ag.buyerApprovedAt) {
      if (ag.status === "AwaitingApproval") {
        ag.status = "ApprovedForEscrow";
      }
      if (!order) {
        const sellerAgent = db.agents.find((a) => a.id === ag.sellerAgentId);
        order = {
          id: crypto.randomUUID(),
          agreementId: ag.id,
          onchainOrderId: null,
          chainId: ag.chainId,
          contractAddress: env.NEXT_PUBLIC_OTC_CONTRACT_ADDRESS || null,
          sellerUserId: ag.sellerUserId,
          buyerUserId: ag.buyerUserId,
          sellerWallet: ag.sellerWallet,
          buyerWallet: ag.buyerWallet,
          baseTokenAddress: ag.baseTokenAddress,
          baseTokenSymbol: ag.baseTokenSymbol,
          baseTokenDecimals: ag.baseTokenDecimals,
          quoteTokenAddress: ag.quoteTokenAddress,
          quoteTokenSymbol: ag.quoteTokenSymbol,
          quoteTokenDecimals: ag.quoteTokenDecimals,
          baseAmountRaw: ag.baseQuantityRaw,
          quoteGrossRaw: ag.quoteGrossRaw,
          appliedFeeBps: ag.feeBps,
          protocolFeeRaw: ag.protocolFeeRaw,
          sellerNetRaw: ag.sellerNetRaw,
          minSellerNetRaw: sellerAgent?.limitQuoteRaw ?? ag.sellerNetRaw,
          status: "PendingEscrow",
          escrowTxHash: null,
          escrowBlockNumber: null,
          fulfillTxHash: null,
          fulfillBlockNumber: null,
          cancelTxHash: null,
          isSimulation: diag.isSimulationMode,
          expiresAt: ag.expiresAt,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.orders.push(order);

        db.negotiationMessages.push({
          id: crypto.randomUUID(),
          negotiationId: ag.negotiationId,
          roundNumber: 99,
          actorAgentId: null,
          actorSide: "SYSTEM",
          eventCode: "AWAITING_SETTLEMENT",
          actionType: "SYSTEM",
          proposedQuoteGrossRaw: ag.quoteGrossRaw,
          feeBps: ag.feeBps,
          protocolFeeRaw: ag.protocolFeeRaw,
          sellerNetRaw: ag.sellerNetRaw,
          rationalePublic:
            "Both principals authorized OTC agreement. Escrow order ready for wallet settlement.",
          aiMode: "deterministic",
          createdAt: nowIso,
        });
      }
    }

    return { ok: true, agreement: ag, order };
  });
}

/**
 * Executes and cryptographically verifies an OTC settlement step on Solana Mainnet (`mainnet-beta`):
 * - `ESCROW`: verifies Seller's Ed25519 signature over the serialized atomic swap transaction + Munara OTC Program instruction.
 * - `FULFILL`: verifies the co-signed atomic swap confirmed on Solana Mainnet with Munara OTC Program execution + exact BigInt asset deltas.
 * - `CANCEL`: verifies Seller's Ed25519 cancellation signature (`munara:cancel:<orderId>`) prior to fulfillment.
 */
export async function processEscrowAction(params: {
  orderId: string;
  userId: string;
  action: "ESCROW" | "FULFILL" | "CANCEL";
  txHash?: string;
}): Promise<{
  ok: boolean;
  reason?: string;
  order?: OrderRecord;
  trade?: TradeRecord;
}> {
  const env = getServerEnv();
  const nowIso = new Date().toISOString();
  const treasuryAddress = (
    env.PROTOCOL_TREASURY_ADDRESS || SOLANA_MAINNET_DEFAULTS.treasuryAddress
  ).trim();

  if (!params.txHash || !params.txHash.trim()) {
    return {
      ok: false,
      reason:
        params.action === "CANCEL"
          ? "CANCEL_SIGNATURE_REQUIRED"
          : "TX_PROOF_REQUIRED_FOR_ONCHAIN_VERIFICATION",
    };
  }

  // Load order first so verification checks exact bilateral wallets, mints, and BigInt amounts
  const sb = getSupabaseAdmin();
  let targetOrder: OrderRecord | null = null;
  if (sb) {
    const { data: ordRow } = await sb
      .from("orders")
      .select("*")
      .eq("id", params.orderId)
      .maybeSingle();
    if (ordRow) targetOrder = mapOrder(ordRow);
  } else {
    const snap = await readLocalSnapshot();
    targetOrder = snap.orders.find((o) => o.id === params.orderId) ?? null;
  }

  if (!targetOrder) {
    return { ok: false, reason: "ORDER_NOT_FOUND" };
  }

  const expectedOrder: ExpectedOtcOrderVerification = {
    orderId: targetOrder.id,
    sellerWallet: targetOrder.sellerWallet,
    buyerWallet: targetOrder.buyerWallet,
    treasuryAddress,
    baseTokenAddress: targetOrder.baseTokenAddress,
    baseAmountRaw: BigInt(targetOrder.baseAmountRaw),
    quoteTokenAddress: targetOrder.quoteTokenAddress,
    sellerNetRaw: BigInt(targetOrder.sellerNetRaw),
    protocolFeeRaw: BigInt(targetOrder.protocolFeeRaw),
    minSellerNetRaw: BigInt(targetOrder.minSellerNetRaw),
    appliedFeeBps: targetOrder.appliedFeeBps,
  };

  let verifiedBlock = Math.floor(Date.now() / 1000);
  let verifiedOnchainOrderId: string | undefined;
  let verifiedEscrowContract: string | undefined;
  const rawProof = params.txHash.trim();

  if (params.action === "ESCROW") {
    if (targetOrder.sellerUserId !== params.userId) {
      return { ok: false, reason: "ONLY_SELLER_CAN_ESCROW" };
    }
    const check = rawProof.startsWith("partial:")
      ? await verifyStagedOtcWireTransaction({
          partialPayload: rawProof,
          order: expectedOrder,
        })
      : await verifyAtomicOtcSettlementOnChain({
          txHash: rawProof,
          order: expectedOrder,
        });
    if (!check.verified) {
      return { ok: false, reason: check.reason || "ESCROW_VERIFICATION_FAILED" };
    }
    if ("blockNumber" in check && typeof check.blockNumber === "number") {
      verifiedBlock = check.blockNumber;
    }
    verifiedOnchainOrderId = check.onchainOrderId;
    verifiedEscrowContract = check.escrowContractAddress;
  } else if (params.action === "FULFILL") {
    if (targetOrder.buyerUserId !== params.userId) {
      return { ok: false, reason: "ONLY_DESIGNATED_BUYER_CAN_FULFILL" };
    }
    const check = await verifyAtomicOtcSettlementOnChain({
      txHash: rawProof,
      order: expectedOrder,
    });
    if (!check.verified) {
      return { ok: false, reason: check.reason || "SETTLEMENT_VERIFICATION_FAILED" };
    }
    verifiedBlock = check.blockNumber ?? verifiedBlock;
    verifiedOnchainOrderId = check.onchainOrderId;
    verifiedEscrowContract = check.escrowContractAddress;
  } else {
    if (targetOrder.sellerUserId !== params.userId) {
      return { ok: false, reason: "ONLY_SELLER_CAN_CANCEL" };
    }
    const cancelCheck = await verifyOrderCancelAuthorization({
      proof: rawProof,
      orderId: targetOrder.id,
      sellerWallet: targetOrder.sellerWallet,
    });
    if (!cancelCheck.verified) {
      return { ok: false, reason: cancelCheck.reason || "CANCEL_VERIFICATION_FAILED" };
    }
  }

  return withLocalOrSupabaseOrderAction({
    orderId: params.orderId,
    userId: params.userId,
    action: params.action,
    txHash: rawProof,
    blockNumber: verifiedBlock,
    onchainOrderId: verifiedOnchainOrderId,
    escrowContractAddress: verifiedEscrowContract,
    isSimulation: false,
    treasuryAddress,
    nowIso,
  });
}

async function withLocalOrSupabaseOrderAction(p: {
  orderId: string;
  userId: string;
  action: "ESCROW" | "FULFILL" | "CANCEL";
  txHash: string;
  blockNumber: number;
  onchainOrderId?: string;
  escrowContractAddress?: string;
  isSimulation: boolean;
  treasuryAddress: string;
  nowIso: string;
}): Promise<{ ok: boolean; reason?: string; order?: OrderRecord; trade?: TradeRecord }> {
  const sb = getSupabaseAdmin();

  if (sb) {
    const { data: ordRow } = await sb.from("orders").select("*").eq("id", p.orderId).maybeSingle();
    if (!ordRow) return { ok: false, reason: "ORDER_NOT_FOUND" };
    const ord = mapOrder(ordRow);

    if (p.action === "ESCROW") {
      if (ord.sellerUserId !== p.userId) return { ok: false, reason: "ONLY_SELLER_CAN_ESCROW" };
      if (ord.status !== "PendingEscrow") return { ok: false, reason: "INVALID_ORDER_STATE" };
      if (new Date(ord.expiresAt).getTime() <= Date.now()) return { ok: false, reason: "ORDER_EXPIRED" };

      const { data: u, error } = await sb
        .from("orders")
        .update({
          status: "Escrowed",
          escrow_tx_hash: p.txHash,
          escrow_block_number: p.blockNumber,
          onchain_order_id: p.onchainOrderId ?? ord.onchainOrderId,
          is_simulation: p.isSimulation,
          updated_at: p.nowIso,
        })
        .eq("id", ord.id)
        .eq("status", "PendingEscrow")
        .select("*")
        .single();
      if (error || !u) return { ok: false, reason: error?.message || "ESCROW_UPDATE_FAILED" };
      await sb.from("agreements").update({ status: "Escrowed", updated_at: p.nowIso }).eq("id", ord.agreementId);
      return { ok: true, order: mapOrder(u) };
    }

    if (p.action === "CANCEL") {
      if (ord.sellerUserId !== p.userId) return { ok: false, reason: "ONLY_SELLER_CAN_CANCEL" };
      if (!["PendingEscrow", "Escrowed"].includes(ord.status)) {
        return { ok: false, reason: "CANNOT_CANCEL_SETTLED_OR_CANCELLED_ORDER" };
      }
      const { data: u, error } = await sb
        .from("orders")
        .update({
          status: "Cancelled",
          cancel_tx_hash: p.txHash,
          updated_at: p.nowIso,
        })
        .eq("id", ord.id)
        .select("*")
        .single();
      if (error || !u) return { ok: false, reason: error?.message || "CANCEL_FAILED" };
      await sb.from("agreements").update({ status: "Cancelled", updated_at: p.nowIso }).eq("id", ord.agreementId);
      return { ok: true, order: mapOrder(u) };
    }

    // FULFILL
    if (ord.buyerUserId !== p.userId) return { ok: false, reason: "ONLY_DESIGNATED_BUYER_CAN_FULFILL" };
    if (ord.status !== "Escrowed") return { ok: false, reason: "ORDER_NOT_ESCROWED" };
    if (new Date(ord.expiresAt).getTime() <= Date.now()) return { ok: false, reason: "ORDER_EXPIRED" };
    if (BigInt(ord.sellerNetRaw) < BigInt(ord.minSellerNetRaw)) {
      return { ok: false, reason: "SELLER_NET_FLOOR_VIOLATED" };
    }

    const { data: u, error } = await sb
      .from("orders")
      .update({
        status: "Fulfilled",
        fulfill_tx_hash: p.txHash,
        fulfill_block_number: p.blockNumber,
        is_simulation: p.isSimulation,
        updated_at: p.nowIso,
      })
      .eq("id", ord.id)
      .eq("status", "Escrowed")
      .select("*")
      .single();
    if (error || !u) return { ok: false, reason: error?.message || "DOUBLE_FULFILL_PREVENTED" };

    const { data: tr, error: trErr } = await sb
      .from("trades")
      .insert({
        order_id: ord.id,
        agreement_id: ord.agreementId,
        chain_id: ord.chainId,
        seller_user_id: ord.sellerUserId,
        buyer_user_id: ord.buyerUserId,
        seller_wallet: ord.sellerWallet,
        buyer_wallet: ord.buyerWallet,
        base_token_symbol: ord.baseTokenSymbol,
        base_amount_raw: ord.baseAmountRaw,
        base_decimals: ord.baseTokenDecimals,
        quote_token_symbol: ord.quoteTokenSymbol,
        quote_gross_raw: ord.quoteGrossRaw,
        protocol_fee_raw: ord.protocolFeeRaw,
        seller_net_raw: ord.sellerNetRaw,
        quote_decimals: ord.quoteTokenDecimals,
        applied_fee_bps: ord.appliedFeeBps,
        tx_hash: p.txHash,
        block_number: p.blockNumber,
        is_simulation: p.isSimulation,
      })
      .select("*")
      .single();
    if (trErr || !tr) return { ok: false, reason: trErr?.message || "TRADE_RECORD_FAILED" };

    await sb.from("protocol_fees").insert({
      trade_id: tr.id,
      order_id: ord.id,
      chain_id: ord.chainId,
      token_address: ord.quoteTokenAddress,
      token_symbol: ord.quoteTokenSymbol,
      token_decimals: ord.quoteTokenDecimals,
      gross_amount_raw: ord.quoteGrossRaw,
      fee_bps: ord.appliedFeeBps,
      fee_amount_raw: ord.protocolFeeRaw,
      seller_net_raw: ord.sellerNetRaw,
      treasury_address: p.treasuryAddress,
      tx_hash: p.txHash,
      block_number: p.blockNumber,
      is_simulation: p.isSimulation,
    });

    await sb.from("agreements").update({ status: "Settled", updated_at: p.nowIso }).eq("id", ord.agreementId);
    const { data: ag } = await sb.from("agreements").select("*").eq("id", ord.agreementId).maybeSingle();
    if (ag) {
      await sb
        .from("agents")
        .update({ status: "Completed", updated_at: p.nowIso })
        .in("id", [ag.seller_agent_id, ag.buyer_agent_id]);
    }
    return { ok: true, order: mapOrder(u), trade: mapTrade(tr) };
  }

  return withLocalTx((db) => {
    const ord = db.orders.find((o) => o.id === p.orderId);
    if (!ord) return { ok: false, reason: "ORDER_NOT_FOUND" };
    const ag = db.agreements.find((a) => a.id === ord.agreementId);

    // Prevent txHash replay across orders/trades
    const txUsed =
      db.orders.some(
        (o) =>
          o.escrowTxHash === p.txHash ||
          o.fulfillTxHash === p.txHash ||
          o.cancelTxHash === p.txHash
      ) || db.trades.some((t) => t.txHash === p.txHash);
    if (txUsed) return { ok: false, reason: "TX_HASH_ALREADY_RECORDED" };

    if (p.action === "ESCROW") {
      if (ord.sellerUserId !== p.userId) return { ok: false, reason: "ONLY_SELLER_CAN_ESCROW" };
      if (ord.status !== "PendingEscrow") return { ok: false, reason: "INVALID_ORDER_STATE" };
      if (new Date(ord.expiresAt).getTime() <= Date.now()) {
        ord.status = "Expired";
        return { ok: false, reason: "ORDER_EXPIRED" };
      }
      if (BigInt(ord.sellerNetRaw) < BigInt(ord.minSellerNetRaw)) {
        return { ok: false, reason: "SELLER_NET_FLOOR_VIOLATED" };
      }

      ord.status = "Escrowed";
      if (p.escrowContractAddress) {
        ord.contractAddress = p.escrowContractAddress;
      }
      ord.escrowTxHash = p.txHash;
      ord.escrowBlockNumber = p.blockNumber;
      ord.onchainOrderId = p.onchainOrderId ?? `${db.orders.indexOf(ord) + 1}`;
      ord.isSimulation = p.isSimulation;
      ord.updatedAt = p.nowIso;

      if (ag) {
        if (!ag.sellerApprovedAt) ag.sellerApprovedAt = p.nowIso;
        ag.status = "Escrowed";
        ag.updatedAt = p.nowIso;
        for (const agent of db.agents) {
          if (agent.id === ag.sellerAgentId || agent.id === ag.buyerAgentId) {
            agent.status = "Settling";
            agent.updatedAt = p.nowIso;
          }
        }
      }
      return { ok: true, order: ord };
    }

    if (p.action === "CANCEL") {
      if (ord.sellerUserId !== p.userId) return { ok: false, reason: "ONLY_SELLER_CAN_CANCEL" };
      if (ord.status !== "PendingEscrow" && ord.status !== "Escrowed") {
        return { ok: false, reason: "CANNOT_CANCEL_COMPLETED_OR_CANCELLED_ORDER" };
      }
      ord.status = "Cancelled";
      ord.cancelTxHash = p.txHash;
      ord.updatedAt = p.nowIso;
      if (ag) {
        ag.status = "Cancelled";
        ag.updatedAt = p.nowIso;
        const nowMs = Date.now();
        for (const agent of db.agents) {
          if (agent.id === ag.sellerAgentId) {
            agent.status = "Cancelled";
            agent.updatedAt = p.nowIso;
            const si = db.intents.find((i) => i.agentId === agent.id);
            if (si) {
              si.status = "Closed";
              si.updatedAt = p.nowIso;
            }
          } else if (agent.id === ag.buyerAgentId && agent.status !== "Cancelled") {
            const exp = new Date(agent.expiresAt).getTime() <= nowMs;
            agent.status = exp ? "Expired" : "Active";
            agent.updatedAt = p.nowIso;
            const bi = db.intents.find((i) => i.agentId === agent.id);
            if (bi) {
              bi.status = exp ? "Expired" : "Open";
              bi.updatedAt = p.nowIso;
            }
          }
        }
      }
      return { ok: true, order: ord };
    }

    // FULFILL
    if (ord.buyerUserId !== p.userId) return { ok: false, reason: "ONLY_DESIGNATED_BUYER_CAN_FULFILL" };
    if (ord.status !== "Escrowed") return { ok: false, reason: "ORDER_NOT_ESCROWED" };
    if (new Date(ord.expiresAt).getTime() <= Date.now()) {
      ord.status = "Expired";
      return { ok: false, reason: "ORDER_EXPIRED" };
    }
    if (BigInt(ord.sellerNetRaw) < BigInt(ord.minSellerNetRaw)) {
      return { ok: false, reason: "SELLER_NET_FLOOR_VIOLATED" };
    }

    ord.status = "Fulfilled";
    ord.fulfillTxHash = p.txHash;
    ord.fulfillBlockNumber = p.blockNumber;
    ord.isSimulation = p.isSimulation;
    ord.updatedAt = p.nowIso;

    const trade: TradeRecord = {
      id: crypto.randomUUID(),
      orderId: ord.id,
      agreementId: ord.agreementId,
      chainId: ord.chainId,
      sellerUserId: ord.sellerUserId,
      buyerUserId: ord.buyerUserId,
      sellerWallet: ord.sellerWallet,
      buyerWallet: ord.buyerWallet,
      baseTokenSymbol: ord.baseTokenSymbol,
      baseAmountRaw: ord.baseAmountRaw,
      baseDecimals: ord.baseTokenDecimals,
      quoteTokenSymbol: ord.quoteTokenSymbol,
      quoteGrossRaw: ord.quoteGrossRaw,
      protocolFeeRaw: ord.protocolFeeRaw,
      sellerNetRaw: ord.sellerNetRaw,
      quoteDecimals: ord.quoteTokenDecimals,
      appliedFeeBps: ord.appliedFeeBps,
      txHash: p.txHash,
      blockNumber: p.blockNumber,
      isSimulation: p.isSimulation,
      confirmedAt: p.nowIso,
    };
    db.trades.push(trade);

    const feeRec: ProtocolFeeRecord = {
      id: crypto.randomUUID(),
      tradeId: trade.id,
      orderId: ord.id,
      chainId: ord.chainId,
      tokenAddress: ord.quoteTokenAddress,
      tokenSymbol: ord.quoteTokenSymbol,
      tokenDecimals: ord.quoteTokenDecimals,
      grossAmountRaw: ord.quoteGrossRaw,
      feeBps: ord.appliedFeeBps,
      feeAmountRaw: ord.protocolFeeRaw,
      sellerNetRaw: ord.sellerNetRaw,
      treasuryAddress: p.treasuryAddress,
      txHash: p.txHash,
      blockNumber: p.blockNumber,
      isSimulation: p.isSimulation,
      recordedAt: p.nowIso,
    };
    db.protocolFees.push(feeRec);

    if (ag) {
      if (!ag.buyerApprovedAt) ag.buyerApprovedAt = p.nowIso;
      ag.status = "Settled";
      ag.updatedAt = p.nowIso;
      db.negotiationMessages.push({
        id: crypto.randomUUID(),
        negotiationId: ag.negotiationId,
        roundNumber: 100,
        actorAgentId: null,
        actorSide: "SYSTEM",
        eventCode: "SETTLED",
        actionType: "SYSTEM",
        proposedQuoteGrossRaw: ord.quoteGrossRaw,
        feeBps: ord.appliedFeeBps,
        protocolFeeRaw: ord.protocolFeeRaw,
        sellerNetRaw: ord.sellerNetRaw,
        rationalePublic: `Atomic OTC settlement confirmed (${
          p.isSimulation ? "DEVELOPMENT SIMULATION" : `Block #${p.blockNumber}`
        }).`,
        aiMode: "deterministic",
        createdAt: p.nowIso,
      });

      for (const agent of db.agents) {
        if (agent.id === ag.sellerAgentId || agent.id === ag.buyerAgentId) {
          agent.status = "Completed";
          agent.updatedAt = p.nowIso;
        }
      }
    }

    return { ok: true, order: ord, trade };
  });
}

/**
 * Slot Purchase Flow (Section 15.2):
 * 0.20 USDC for 30 days. Unique paymentIntentId prevents replay;
 * never grants slots from unverified browser tx hashes.
 */
export async function createSlotPurchaseIntent(params: {
  userId: string;
  payerWallet: string;
}): Promise<PaymentIntentRecord> {
  const env = getServerEnv();
  const diag = getRuntimeDiagnostics();
  const sb = getSupabaseAdmin();
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const intentHash = `mnra_${crypto.randomBytes(24).toString("hex")}`;

  const priceParts = env.PAID_AGENT_SLOT_PRICE_USDC.split(".");
  const amountRaw = (
    BigInt(priceParts[0] || "0") * 1_000_000n +
    BigInt(((priceParts[1] || "") + "000000").slice(0, 6))
  ).toString();

  const paymentToken =
    env.AGENT_SLOT_PAYMENT_TOKEN_ADDRESS || SOLANA_MAINNET_DEFAULTS.slotPaymentTokenAddress;
  const treasury =
    env.PROTOCOL_TREASURY_ADDRESS || SOLANA_MAINNET_DEFAULTS.treasuryAddress;

  if (sb) {
    const { data, error } = await sb
      .from("payment_intents")
      .insert({
        intent_hash: intentHash,
        user_id: params.userId,
        payer_wallet: params.payerWallet.trim(),
        plan_code: "EXTRA_SLOT_30D",
        chain_id: diag.chainId,
        payment_token_address: paymentToken.trim(),
        payment_token_symbol: "USDC",
        payment_token_decimals: 6,
        amount_raw: amountRaw,
        recipient_treasury: treasury.trim(),
        status: "Pending",
        expires_at: expiresAt,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create payment intent");
    return mapPaymentIntent(data);
  }

  return withLocalTx((db) => {
    const rec: PaymentIntentRecord = {
      id: crypto.randomUUID(),
      intentHash,
      userId: params.userId,
      payerWallet: params.payerWallet.trim(),
      planCode: "EXTRA_SLOT_30D",
      chainId: diag.chainId,
      paymentTokenAddress: paymentToken.trim(),
      paymentTokenSymbol: "USDC",
      paymentTokenDecimals: 6,
      amountRaw,
      recipientTreasury: treasury.trim(),
      status: "Pending",
      expiresAt,
      createdAt: nowIso,
    };
    db.paymentIntents.push(rec);
    return rec;
  });
}

export async function confirmSlotPurchasePayment(params: {
  paymentIntentId: string;
  userId: string;
  txHash?: string;
}): Promise<{
  ok: boolean;
  reason?: string;
  payment?: PaymentRecord;
  entitlement?: AgentSlotEntitlementRecord;
}> {
  const env = getServerEnv();
  const sb = getSupabaseAdmin();

  if (!params.txHash || !params.txHash.trim()) {
    return { ok: false, reason: "TX_HASH_REQUIRED" };
  }

  const finalTxHash = params.txHash.trim();
  const durationMs = env.PAID_AGENT_SLOT_DURATION_DAYS * 24 * 60 * 60 * 1000;
  const now = new Date();
  const nowIso = now.toISOString();
  const entExpiresIso = new Date(now.getTime() + durationMs).toISOString();

  if (sb) {
    const { data: pi } = await sb
      .from("payment_intents")
      .select("*")
      .eq("id", params.paymentIntentId)
      .eq("user_id", params.userId)
      .maybeSingle();
    if (!pi) return { ok: false, reason: "PAYMENT_INTENT_NOT_FOUND" };
    if (pi.status !== "Pending") return { ok: false, reason: "PAYMENT_INTENT_ALREADY_PROCESSED" };
    if (new Date(pi.expires_at).getTime() <= now.getTime()) {
      return { ok: false, reason: "PAYMENT_INTENT_EXPIRED" };
    }

    const check = await verifySlotPaymentOnChain({
      txHash: finalTxHash,
      expectedPaymentIntentId: String(pi.id),
      expectedIntentHash: pi.intent_hash,
      expectedPayer: pi.payer_wallet,
      expectedToken: pi.payment_token_address,
      expectedAmountRaw: BigInt(pi.amount_raw),
    });
    if (!check.verified) {
      return { ok: false, reason: check.reason || "PAYMENT_VERIFICATION_FAILED" };
    }
    const blockNumber = check.blockNumber ?? Math.floor(now.getTime() / 1000);
    const confirmations = check.confirmations ?? 1;

    const { data: dupTx } = await sb
      .from("payments")
      .select("id")
      .eq("tx_hash", finalTxHash)
      .maybeSingle();
    if (dupTx) return { ok: false, reason: "PAYMENT_TX_REPLAY_DETECTED" };

    const { data: lockedPi } = await sb
      .from("payment_intents")
      .update({ status: "Confirmed" })
      .eq("id", pi.id)
      .eq("status", "Pending")
      .select("*")
      .maybeSingle();
    if (!lockedPi) return { ok: false, reason: "PAYMENT_INTENT_ALREADY_PROCESSED" };

    const { data: payRow, error: pErr } = await sb
      .from("payments")
      .insert({
        payment_intent_id: pi.id,
        user_id: params.userId,
        payer_wallet: pi.payer_wallet,
        chain_id: pi.chain_id,
        token_address: pi.payment_token_address,
        token_symbol: pi.payment_token_symbol,
        token_decimals: pi.payment_token_decimals,
        amount_raw: pi.amount_raw,
        tx_hash: finalTxHash,
        block_number: blockNumber,
        confirmations,
        is_simulation: false,
      })
      .select("*")
      .single();
    if (pErr || !payRow) return { ok: false, reason: pErr?.message || "PAYMENT_INSERT_FAILED" };

    const { data: entRow, error: eErr } = await sb
      .from("agent_slot_entitlements")
      .insert({
        user_id: params.userId,
        payment_id: payRow.id,
        slots_granted: 1,
        starts_at: nowIso,
        expires_at: entExpiresIso,
        status: "Active",
      })
      .select("*")
      .single();
    if (eErr || !entRow) return { ok: false, reason: eErr?.message || "ENTITLEMENT_FAILED" };

    return {
      ok: true,
      payment: mapPayment(payRow),
      entitlement: {
        id: String(entRow.id),
        userId: String(entRow.user_id),
        paymentId: String(entRow.payment_id),
        slotsGranted: Number(entRow.slots_granted),
        startsAt: String(entRow.starts_at),
        expiresAt: String(entRow.expires_at),
        status: entRow.status,
        createdAt: String(entRow.created_at),
      },
    };
  }

  // Local store path: verify on-chain against Solana Mainnet RPC outside lock
  const snap = await readLocalSnapshot();
  const snapPi = snap.paymentIntents.find(
    (i) => i.id === params.paymentIntentId && i.userId === params.userId
  );
  if (!snapPi) return { ok: false, reason: "PAYMENT_INTENT_NOT_FOUND" };

  const check = await verifySlotPaymentOnChain({
    txHash: finalTxHash,
    expectedPaymentIntentId: snapPi.id,
    expectedIntentHash: snapPi.intentHash,
    expectedPayer: snapPi.payerWallet,
    expectedToken: snapPi.paymentTokenAddress,
    expectedAmountRaw: BigInt(snapPi.amountRaw),
  });
  if (!check.verified) {
    return { ok: false, reason: check.reason || "PAYMENT_VERIFICATION_FAILED" };
  }
  const blockNumber = check.blockNumber ?? Math.floor(now.getTime() / 1000);
  const confirmations = check.confirmations ?? 1;

  return withLocalTx((db) => {
    const pi = db.paymentIntents.find(
      (i) => i.id === params.paymentIntentId && i.userId === params.userId
    );
    if (!pi) return { ok: false, reason: "PAYMENT_INTENT_NOT_FOUND" };
    if (pi.status !== "Pending") return { ok: false, reason: "PAYMENT_INTENT_ALREADY_PROCESSED" };
    if (new Date(pi.expiresAt).getTime() <= now.getTime()) {
      pi.status = "Expired";
      return { ok: false, reason: "PAYMENT_INTENT_EXPIRED" };
    }
    if (db.payments.some((p) => p.txHash.trim() === finalTxHash.trim())) {
      return { ok: false, reason: "PAYMENT_TX_REPLAY_DETECTED" };
    }

    pi.status = "Confirmed";
    const payment: PaymentRecord = {
      id: crypto.randomUUID(),
      paymentIntentId: pi.id,
      userId: params.userId,
      payerWallet: pi.payerWallet,
      chainId: pi.chainId,
      tokenAddress: pi.paymentTokenAddress,
      tokenSymbol: pi.paymentTokenSymbol,
      tokenDecimals: pi.paymentTokenDecimals,
      amountRaw: pi.amountRaw,
      txHash: finalTxHash,
      blockNumber,
      confirmations,
      isSimulation: false,
      confirmedAt: nowIso,
    };
    db.payments.push(payment);

    const entitlement: AgentSlotEntitlementRecord = {
      id: crypto.randomUUID(),
      userId: params.userId,
      paymentId: payment.id,
      slotsGranted: 1,
      startsAt: nowIso,
      expiresAt: entExpiresIso,
      status: "Active",
      createdAt: nowIso,
    };
    db.slotEntitlements.push(entitlement);

    db.usageEvents.push({
      id: crypto.randomUUID(),
      userId: params.userId,
      category: "BILLING",
      action: "SLOT_PURCHASE_CONFIRMED",
      units: 1,
      metadata: { txHash: finalTxHash, amountRaw: pi.amountRaw, isSimulation: false },
      createdAt: nowIso,
    });

    return { ok: true, payment, entitlement };
  });
}

/**
 * Retrieves full user workspace data with strict counterparty privacy filtering:
 * Counterparty agents NEVER include `limitQuoteRaw` or `strategy`.
 */
export async function getUserWorkspaceData(userId: string, walletAddress: string) {
  const sb = getSupabaseAdmin();
  const quota = await repo.getSlotQuotaState(userId, walletAddress);
  const access = await repo.getOrInitTokenAccess(userId, walletAddress);

  if (sb) {
    const [
      { data: myAgents },
      { data: negs },
      { data: ags },
      { data: ords },
      { data: trs },
      { data: pis },
      { data: pays },
      { data: ents },
      { data: fees },
      { data: aiRows },
    ] = await Promise.all([
      sb.from("agents").select("*").eq("owner_user_id", userId).order("created_at", { ascending: false }),
      sb
        .from("negotiations")
        .select("*")
        .or(`seller_user_id.eq.${userId},buyer_user_id.eq.${userId}`)
        .order("updated_at", { ascending: false }),
      sb
        .from("agreements")
        .select("*")
        .or(`seller_user_id.eq.${userId},buyer_user_id.eq.${userId}`)
        .order("created_at", { ascending: false }),
      sb
        .from("orders")
        .select("*")
        .or(`seller_user_id.eq.${userId},buyer_user_id.eq.${userId}`)
        .order("created_at", { ascending: false }),
      sb
        .from("trades")
        .select("*")
        .or(`seller_user_id.eq.${userId},buyer_user_id.eq.${userId}`)
        .order("confirmed_at", { ascending: false }),
      sb.from("payment_intents").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
      sb.from("payments").select("*").eq("user_id", userId).order("confirmed_at", { ascending: false }),
      sb
        .from("agent_slot_entitlements")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      sb.from("protocol_fees").select("*").order("recorded_at", { ascending: false }).limit(50),
      sb.from("ai_usage").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(50),
    ]);

    const negIds = (negs ?? []).map((n) => String(n.id));
    let messages: NegotiationMessageRecord[] = [];
    if (negIds.length > 0) {
      const { data: msgRows } = await sb
        .from("negotiation_messages")
        .select("*")
        .in("negotiation_id", negIds)
        .order("created_at", { ascending: true });
      messages = (msgRows ?? []).map(mapNegMessage);
    }

    const myTradeIds = new Set((trs ?? []).map((t) => String(t.id)));
    return {
      quota,
      tokenAccess: access,
      agents: (myAgents ?? []).map(mapAgent),
      negotiations: (negs ?? []).map(mapNegotiation),
      messages,
      agreements: (ags ?? []).map(mapAgreement).filter((a) => a.status !== "Cancelled"),
      orders: (ords ?? []).map(mapOrder).filter((o) => o.status !== "Cancelled"),
      trades: (trs ?? []).map(mapTrade),
      paymentIntents: (pis ?? []).map(mapPaymentIntent),
      payments: (pays ?? []).map(mapPayment),
      entitlements: (ents ?? []).map((e) => ({
        id: String(e.id),
        userId: String(e.user_id),
        paymentId: String(e.payment_id),
        slotsGranted: Number(e.slots_granted),
        startsAt: String(e.starts_at),
        expiresAt: String(e.expires_at),
        status: e.status as AgentSlotEntitlementRecord["status"],
        createdAt: String(e.created_at),
      })),
      protocolFees: (fees ?? [])
        .filter((f) => myTradeIds.has(String(f.trade_id)))
        .map(mapProtocolFee),
      aiUsage: (aiRows ?? []).map((u) => ({
        id: String(u.id),
        userId: u.user_id ? String(u.user_id) : null,
        negotiationId: u.negotiation_id ? String(u.negotiation_id) : null,
        provider: String(u.provider),
        model: String(u.model),
        promptTokens: Number(u.prompt_tokens),
        completionTokens: Number(u.completion_tokens),
        estimatedCostUsd: Number(u.estimated_cost_usd),
        fallbackUsed: Boolean(u.fallback_used),
        createdAt: String(u.created_at),
      })),
    };
  }

  // Auto-reconcile any stale un-escrowed deals whose seller or buyer agent was already cancelled/paused
  let db = await readLocalSnapshot();
  const hasStaleOrphanDeal = db.agreements.some((a) => {
    if (a.status !== "AwaitingApproval" && a.status !== "ApprovedForEscrow") return false;
    const ord = db.orders.find((o) => o.agreementId === a.id);
    if (ord?.status === "Escrowed" || ord?.status === "Fulfilled") return false;
    const sAg = db.agents.find((ag) => ag.id === a.sellerAgentId);
    const bAg = db.agents.find((ag) => ag.id === a.buyerAgentId);
    const deadStatuses = ["Cancelled", "Paused", "Expired"];
    return (
      !sAg ||
      !bAg ||
      deadStatuses.includes(sAg.status) ||
      deadStatuses.includes(bAg.status)
    );
  });

  if (hasStaleOrphanDeal) {
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    await withLocalTx((txDb) => {
      const deadStatuses = ["Cancelled", "Paused", "Expired"];
      const purgeIds = new Set<string>();
      const purgeNegIds = new Set<string>();
      const releaseAgents = new Set<string>();

      for (const a of txDb.agreements) {
        if (a.status !== "AwaitingApproval" && a.status !== "ApprovedForEscrow") continue;
        const ord = txDb.orders.find((o) => o.agreementId === a.id);
        if (ord?.status === "Escrowed" || ord?.status === "Fulfilled") continue;
        const sAg = txDb.agents.find((ag) => ag.id === a.sellerAgentId);
        const bAg = txDb.agents.find((ag) => ag.id === a.buyerAgentId);
        if (
          !sAg ||
          !bAg ||
          deadStatuses.includes(sAg.status) ||
          deadStatuses.includes(bAg.status)
        ) {
          purgeIds.add(a.id);
          purgeNegIds.add(a.negotiationId);
          if (sAg && !deadStatuses.includes(sAg.status)) releaseAgents.add(sAg.id);
          if (bAg && !deadStatuses.includes(bAg.status)) releaseAgents.add(bAg.id);
        }
      }

      if (purgeIds.size > 0) {
        txDb.orders = txDb.orders.filter(
          (o) => !(purgeIds.has(o.agreementId) && o.status === "PendingEscrow")
        );
        txDb.agreements = txDb.agreements.filter((a) => !purgeIds.has(a.id));
        for (const n of txDb.negotiations) {
          if (purgeNegIds.has(n.id) && n.status === "Agreed") {
            n.status = "Rejected";
            n.activeTurn = "NONE";
            n.updatedAt = nowIso;
          }
        }
        for (const cpId of releaseAgents) {
          const cp = txDb.agents.find((ag) => ag.id === cpId);
          if (cp && ["Negotiating", "Agreement Found", "Awaiting Approval"].includes(cp.status)) {
            const exp = new Date(cp.expiresAt).getTime() <= nowMs;
            cp.status = exp ? "Expired" : "Active";
            cp.updatedAt = nowIso;
            const ci = txDb.intents.find((i) => i.agentId === cp.id);
            if (ci) {
              ci.status = exp ? "Expired" : "Open";
              ci.updatedAt = nowIso;
            }
          }
        }
      }
    });
    db = await readLocalSnapshot();
  }

  const negotiations = db.negotiations
    .filter((n) => n.sellerUserId === userId || n.buyerUserId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const negIds = new Set(negotiations.map((n) => n.id));
  const trades = db.trades
    .filter((t) => t.sellerUserId === userId || t.buyerUserId === userId)
    .sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
  const tradeIds = new Set(trades.map((t) => t.id));

  return {
    quota,
    tokenAccess: access,
    agents: db.agents
      .filter((a) => a.ownerUserId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    negotiations,
    messages: db.negotiationMessages.filter((m) => negIds.has(m.negotiationId)),
    agreements: db.agreements
      .filter(
        (a) =>
          (a.sellerUserId === userId || a.buyerUserId === userId) &&
          a.status !== "Cancelled"
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    orders: db.orders
      .filter(
        (o) =>
          (o.sellerUserId === userId || o.buyerUserId === userId) &&
          o.status !== "Cancelled"
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    trades,
    paymentIntents: db.paymentIntents
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    payments: db.payments
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt)),
    entitlements: db.slotEntitlements
      .filter((e) => e.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    protocolFees: db.protocolFees.filter((f) => tradeIds.has(f.tradeId)),
    aiUsage: db.aiUsage.filter((u) => u.userId === userId),
  };
}

function mapNegotiation(r: Record<string, unknown>): NegotiationRecord {
  return {
    id: String(r.id),
    matchId: String(r.match_id),
    sellerAgentId: String(r.seller_agent_id),
    buyerAgentId: String(r.buyer_agent_id),
    sellerUserId: String(r.seller_user_id),
    buyerUserId: String(r.buyer_user_id),
    chainId: Number(r.chain_id),
    baseTokenAddress: String(r.base_token_address),
    baseTokenSymbol: String(r.base_token_symbol),
    baseTokenDecimals: Number(r.base_token_decimals),
    quoteTokenAddress: String(r.quote_token_address),
    quoteTokenSymbol: String(r.quote_token_symbol),
    quoteTokenDecimals: Number(r.quote_token_decimals),
    quantityRaw: String(r.quantity_raw),
    currentRound: Number(r.current_round),
    maxRounds: Number(r.max_rounds),
    activeTurn: r.active_turn as NegotiationRecord["activeTurn"],
    lastOfferQuoteRaw: r.last_offer_quote_raw ? String(r.last_offer_quote_raw) : null,
    feeBps: Number(r.fee_bps),
    status: r.status as NegotiationRecord["status"],
    expiresAt: String(r.expires_at),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapNegMessage(r: Record<string, unknown>): NegotiationMessageRecord {
  return {
    id: String(r.id),
    negotiationId: String(r.negotiation_id),
    roundNumber: Number(r.round_number),
    actorAgentId: r.actor_agent_id ? String(r.actor_agent_id) : null,
    actorSide: r.actor_side as NegotiationMessageRecord["actorSide"],
    eventCode: r.event_code as NegotiationMessageRecord["eventCode"],
    actionType: r.action_type as NegotiationMessageRecord["actionType"],
    proposedQuoteGrossRaw: r.proposed_quote_gross_raw ? String(r.proposed_quote_gross_raw) : null,
    feeBps: Number(r.fee_bps),
    protocolFeeRaw: r.protocol_fee_raw ? String(r.protocol_fee_raw) : null,
    sellerNetRaw: r.seller_net_raw ? String(r.seller_net_raw) : null,
    rationalePublic: String(r.rationale_public),
    aiMode: r.ai_mode as NegotiationMessageRecord["aiMode"],
    createdAt: String(r.created_at),
  };
}

function mapAgreement(r: Record<string, unknown>): AgreementRecord {
  return {
    id: String(r.id),
    negotiationId: String(r.negotiation_id),
    sellerAgentId: String(r.seller_agent_id),
    buyerAgentId: String(r.buyer_agent_id),
    sellerUserId: String(r.seller_user_id),
    buyerUserId: String(r.buyer_user_id),
    sellerWallet: String(r.seller_wallet),
    buyerWallet: String(r.buyer_wallet),
    chainId: Number(r.chain_id),
    baseTokenAddress: String(r.base_token_address),
    baseTokenSymbol: String(r.base_token_symbol),
    baseTokenDecimals: Number(r.base_token_decimals),
    quoteTokenAddress: String(r.quote_token_address),
    quoteTokenSymbol: String(r.quote_token_symbol),
    quoteTokenDecimals: Number(r.quote_token_decimals),
    baseQuantityRaw: String(r.base_quantity_raw),
    quoteGrossRaw: String(r.quote_gross_raw),
    feeBps: Number(r.fee_bps),
    protocolFeeRaw: String(r.protocol_fee_raw),
    sellerNetRaw: String(r.seller_net_raw),
    sellerApprovedAt: r.seller_approved_at ? String(r.seller_approved_at) : null,
    buyerApprovedAt: r.buyer_approved_at ? String(r.buyer_approved_at) : null,
    status: r.status as AgreementRecord["status"],
    expiresAt: String(r.expires_at),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapOrder(r: Record<string, unknown>): OrderRecord {
  return {
    id: String(r.id),
    agreementId: String(r.agreement_id),
    onchainOrderId: r.onchain_order_id ? String(r.onchain_order_id) : null,
    chainId: Number(r.chain_id),
    contractAddress: r.contract_address ? String(r.contract_address) : null,
    sellerUserId: String(r.seller_user_id),
    buyerUserId: String(r.buyer_user_id),
    sellerWallet: String(r.seller_wallet),
    buyerWallet: String(r.buyer_wallet),
    baseTokenAddress: String(r.base_token_address),
    baseTokenSymbol: String(r.base_token_symbol),
    baseTokenDecimals: Number(r.base_token_decimals),
    quoteTokenAddress: String(r.quote_token_address),
    quoteTokenSymbol: String(r.quote_token_symbol),
    quoteTokenDecimals: Number(r.quote_token_decimals),
    baseAmountRaw: String(r.base_amount_raw),
    quoteGrossRaw: String(r.quote_gross_raw),
    appliedFeeBps: Number(r.applied_fee_bps),
    protocolFeeRaw: String(r.protocol_fee_raw),
    sellerNetRaw: String(r.seller_net_raw),
    minSellerNetRaw: String(r.min_seller_net_raw),
    status: r.status as OrderRecord["status"],
    escrowTxHash: r.escrow_tx_hash ? String(r.escrow_tx_hash) : null,
    escrowBlockNumber: r.escrow_block_number !== null && r.escrow_block_number !== undefined ? Number(r.escrow_block_number) : null,
    fulfillTxHash: r.fulfill_tx_hash ? String(r.fulfill_tx_hash) : null,
    fulfillBlockNumber: r.fulfill_block_number !== null && r.fulfill_block_number !== undefined ? Number(r.fulfill_block_number) : null,
    cancelTxHash: r.cancel_tx_hash ? String(r.cancel_tx_hash) : null,
    isSimulation: Boolean(r.is_simulation),
    expiresAt: String(r.expires_at),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapTrade(r: Record<string, unknown>): TradeRecord {
  return {
    id: String(r.id),
    orderId: String(r.order_id),
    agreementId: String(r.agreement_id),
    chainId: Number(r.chain_id),
    sellerUserId: String(r.seller_user_id),
    buyerUserId: String(r.buyer_user_id),
    sellerWallet: String(r.seller_wallet),
    buyerWallet: String(r.buyer_wallet),
    baseTokenSymbol: String(r.base_token_symbol),
    baseAmountRaw: String(r.base_amount_raw),
    baseDecimals: Number(r.base_decimals),
    quoteTokenSymbol: String(r.quote_token_symbol),
    quoteGrossRaw: String(r.quote_gross_raw),
    protocolFeeRaw: String(r.protocol_fee_raw),
    sellerNetRaw: String(r.seller_net_raw),
    quoteDecimals: Number(r.quote_decimals),
    appliedFeeBps: Number(r.applied_fee_bps),
    txHash: String(r.tx_hash),
    blockNumber: Number(r.block_number),
    isSimulation: Boolean(r.is_simulation),
    confirmedAt: String(r.confirmed_at),
  };
}

function mapPaymentIntent(r: Record<string, unknown>): PaymentIntentRecord {
  return {
    id: String(r.id),
    intentHash: String(r.intent_hash),
    userId: String(r.user_id),
    payerWallet: String(r.payer_wallet),
    planCode: String(r.plan_code),
    chainId: Number(r.chain_id),
    paymentTokenAddress: String(r.payment_token_address),
    paymentTokenSymbol: String(r.payment_token_symbol),
    paymentTokenDecimals: Number(r.payment_token_decimals),
    amountRaw: String(r.amount_raw),
    recipientTreasury: String(r.recipient_treasury),
    status: r.status as PaymentIntentRecord["status"],
    expiresAt: String(r.expires_at),
    createdAt: String(r.created_at),
  };
}

function mapPayment(r: Record<string, unknown>): PaymentRecord {
  return {
    id: String(r.id),
    paymentIntentId: String(r.payment_intent_id),
    userId: String(r.user_id),
    payerWallet: String(r.payer_wallet),
    chainId: Number(r.chain_id),
    tokenAddress: String(r.token_address),
    tokenSymbol: String(r.token_symbol),
    tokenDecimals: Number(r.token_decimals),
    amountRaw: String(r.amount_raw),
    txHash: String(r.tx_hash),
    blockNumber: Number(r.block_number),
    confirmations: Number(r.confirmations),
    isSimulation: Boolean(r.is_simulation),
    confirmedAt: String(r.confirmed_at),
  };
}

function mapProtocolFee(r: Record<string, unknown>): ProtocolFeeRecord {
  return {
    id: String(r.id),
    tradeId: String(r.trade_id),
    orderId: String(r.order_id),
    chainId: Number(r.chain_id),
    tokenAddress: String(r.token_address),
    tokenSymbol: String(r.token_symbol),
    tokenDecimals: Number(r.token_decimals),
    grossAmountRaw: String(r.gross_amount_raw),
    feeBps: Number(r.fee_bps),
    feeAmountRaw: String(r.fee_amount_raw),
    sellerNetRaw: String(r.seller_net_raw),
    treasuryAddress: String(r.treasury_address),
    txHash: String(r.tx_hash),
    blockNumber: Number(r.block_number),
    isSimulation: Boolean(r.is_simulation),
    recordedAt: String(r.recorded_at),
  };
}
