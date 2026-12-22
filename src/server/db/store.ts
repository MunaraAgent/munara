import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/config/env";
import {
  SLOT_CONSUMING_STATUSES,
  type AgentEventRecord,
  type AgentRecord,
  type AgentSlotEntitlementRecord,
  type AgreementRecord,
  type AiUsageRecord,
  type BillingPlanRecord,
  type IntentRecord,
  type MatchRecord,
  type NegotiationMessageRecord,
  type NegotiationRecord,
  type OrderRecord,
  type PaymentIntentRecord,
  type PaymentRecord,
  type ProtocolFeeRecord,
  type PublicAgentView,
  type SlotQuotaState,
  type TokenAccessRecord,
  type TokenBenefitSnapshotRecord,
  type TradeRecord,
  type UsageEventRecord,
  type UserRecord,
  type WalletSessionRecord,
} from "@/lib/types";

export interface LocalDatabaseState {
  users: UserRecord[];
  walletSessions: WalletSessionRecord[];
  tokenAccess: TokenAccessRecord[];
  agents: AgentRecord[];
  intents: IntentRecord[];
  matches: MatchRecord[];
  negotiations: NegotiationRecord[];
  negotiationMessages: NegotiationMessageRecord[];
  agreements: AgreementRecord[];
  orders: OrderRecord[];
  trades: TradeRecord[];
  agentEvents: AgentEventRecord[];
  aiUsage: AiUsageRecord[];
  billingPlans: BillingPlanRecord[];
  paymentIntents: PaymentIntentRecord[];
  payments: PaymentRecord[];
  slotEntitlements: AgentSlotEntitlementRecord[];
  protocolFees: ProtocolFeeRecord[];
  benefitSnapshots: TokenBenefitSnapshotRecord[];
  usageEvents: UsageEventRecord[];
}

function createInitialState(): LocalDatabaseState {
  const env = getServerEnv();
  const priceParts = env.PAID_AGENT_SLOT_PRICE_USDC.split(".");
  const priceRaw = (
    BigInt(priceParts[0] || "0") * 1_000_000n +
    BigInt(((priceParts[1] || "") + "000000").slice(0, 6))
  ).toString();

  return {
    users: [],
    walletSessions: [],
    tokenAccess: [],
    agents: [],
    intents: [],
    matches: [],
    negotiations: [],
    negotiationMessages: [],
    agreements: [],
    orders: [],
    trades: [],
    agentEvents: [],
    aiUsage: [],
    billingPlans: [
      {
        code: "EXTRA_SLOT_30D",
        name: `Additional Active Agent Slot (${env.PAID_AGENT_SLOT_DURATION_DAYS} Days)`,
        priceRaw,
        paymentTokenSymbol: "USDC",
        paymentTokenDecimals: 6,
        durationDays: env.PAID_AGENT_SLOT_DURATION_DAYS,
        slotsGranted: 1,
        active: true,
      },
    ],
    paymentIntents: [],
    payments: [],
    slotEntitlements: [],
    protocolFees: [],
    benefitSnapshots: [],
    usageEvents: [],
  };
}

class AsyncMutex {
  private chain: Promise<void> = Promise.resolve();

  async runExclusive<T>(fn: () => Promise<T> | T): Promise<T> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.chain;
    this.chain = prev.then(() => next);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

const globalMutex = new AsyncMutex();

export interface EdgeStateAdapter {
  read: () => Partial<LocalDatabaseState> | null;
  write: (state: LocalDatabaseState) => void;
}

let edgeStateAdapter: EdgeStateAdapter | null = null;

export function setEdgeStateAdapter(adapter: EdgeStateAdapter | null): void {
  edgeStateAdapter = adapter;
}

function getStoreFilePath(): string {
  if (process.env.Munara_LOCAL_DB_PATH) {
    return process.env.Munara_LOCAL_DB_PATH;
  }
  return path.join(process.cwd(), ".data", "munara-db.json");
}

function readLocalDisk(): LocalDatabaseState {
  if (edgeStateAdapter) {
    const raw = edgeStateAdapter.read();
    if (!raw) {
      const initial = createInitialState();
      edgeStateAdapter.write(initial);
      return initial;
    }
    return { ...createInitialState(), ...raw };
  }
  const filePath = getStoreFilePath();
  if (!fs.existsSync(filePath)) {
    const initial = createInitialState();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(initial, null, 2), "utf-8");
    return initial;
  }
  const raw = fs.readFileSync(filePath, "utf-8");
  const parsed = JSON.parse(raw) as Partial<LocalDatabaseState>;
  return { ...createInitialState(), ...parsed };
}

function writeLocalDisk(state: LocalDatabaseState): void {
  if (edgeStateAdapter) {
    edgeStateAdapter.write(state);
    return;
  }
  const filePath = getStoreFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), "utf-8");
  fs.renameSync(tmpPath, filePath);
}

let cachedSupabase: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient | null {
  const env = getServerEnv();
  if (
    env.DATA_PROVIDER !== "supabase" ||
    !env.NEXT_PUBLIC_SUPABASE_URL ||
    !env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return null;
  }
  if (!cachedSupabase) {
    cachedSupabase = createClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.SUPABASE_SERVICE_ROLE_KEY,
      {
        auth: { persistSession: false, autoRefreshToken: false },
      }
    );
  }
  return cachedSupabase;
}

/**
 * Runs an atomic read-modify-write transaction against the local persistent store.
 */
export async function withLocalTx<T>(
  mutator: (db: LocalDatabaseState) => Promise<T> | T
): Promise<T> {
  return globalMutex.runExclusive(async () => {
    const db = readLocalDisk();
    const result = await mutator(db);
    writeLocalDisk(db);
    return result;
  });
}

export async function readLocalSnapshot(): Promise<LocalDatabaseState> {
  return globalMutex.runExclusive(() => readLocalDisk());
}

/**
 * Unified Repository abstracting Local Persistent Store & Supabase PostgreSQL.
 * Switching DATA_PROVIDER=local <-> supabase requires zero changes to business logic.
 */
export const repo = {
  isSupabaseActive(): boolean {
    return getSupabaseAdmin() !== null;
  },

  async upsertUserByWallet(walletAddress: string): Promise<UserRecord> {
    const wallet = walletAddress.trim();
    const sb = getSupabaseAdmin();
    const nowIso = new Date().toISOString();

    if (sb) {
      const { data, error } = await sb
        .from("users")
        .upsert(
          { wallet_address: wallet, last_login_at: nowIso },
          { onConflict: "wallet_address" }
        )
        .select("*")
        .single();
      if (error || !data) throw new Error(error?.message || "Failed to upsert user");
      return {
        id: data.id,
        walletAddress: data.wallet_address,
        createdAt: data.created_at,
        lastLoginAt: data.last_login_at,
      };
    }

    return withLocalTx((db) => {
      let existing = db.users.find((u) => u.walletAddress === wallet);
      if (!existing) {
        existing = {
          id: crypto.randomUUID(),
          walletAddress: wallet,
          createdAt: nowIso,
          lastLoginAt: nowIso,
        };
        db.users.push(existing);
      } else {
        existing.lastLoginAt = nowIso;
      }
      return existing;
    });
  },

  async createNonceSession(params: {
    walletAddress: string;
    nonce: string;
    chainId: number;
    expiresAt: string;
    isSimulation: boolean;
  }): Promise<WalletSessionRecord> {
    const wallet = params.walletAddress.trim();
    const sb = getSupabaseAdmin();
    const nowIso = new Date().toISOString();

    if (sb) {
      const { data, error } = await sb
        .from("wallet_sessions")
        .insert({
          wallet_address: wallet,
          nonce: params.nonce,
          chain_id: params.chainId,
          status: "NonceIssued",
          is_simulation: params.isSimulation,
          expires_at: params.expiresAt,
        })
        .select("*")
        .single();
      if (error || !data) throw new Error(error?.message || "Failed to create SIWE nonce");
      return mapWalletSession(data);
    }

    return withLocalTx((db) => {
      const rec: WalletSessionRecord = {
        id: crypto.randomUUID(),
        userId: null,
        walletAddress: wallet,
        nonce: params.nonce,
        chainId: params.chainId,
        sessionTokenHash: null,
        status: "NonceIssued",
        isSimulation: params.isSimulation,
        expiresAt: params.expiresAt,
        verifiedAt: null,
        revokedAt: null,
        createdAt: nowIso,
      };
      db.walletSessions.push(rec);
      return rec;
    });
  },

  async consumeNonceAndActivateSession(params: {
    nonce: string;
    walletAddress: string;
    userId: string;
    sessionTokenHash: string;
    sessionExpiresAt: string;
  }): Promise<{ ok: boolean; reason?: string; session?: WalletSessionRecord }> {
    const wallet = params.walletAddress.trim();
    const sb = getSupabaseAdmin();
    const now = new Date();

    if (sb) {
      const { data: existing } = await sb
        .from("wallet_sessions")
        .select("*")
        .eq("nonce", params.nonce)
        .maybeSingle();

      if (!existing) return { ok: false, reason: "NONCE_NOT_FOUND" };
      if (existing.status !== "NonceIssued") return { ok: false, reason: "NONCE_ALREADY_USED" };
      if (existing.wallet_address !== wallet) return { ok: false, reason: "WALLET_MISMATCH" };
      if (new Date(existing.expires_at).getTime() <= now.getTime()) {
        await sb.from("wallet_sessions").update({ status: "Expired" }).eq("id", existing.id);
        return { ok: false, reason: "NONCE_EXPIRED" };
      }

      const { data: updated, error } = await sb
        .from("wallet_sessions")
        .update({
          user_id: params.userId,
          session_token_hash: params.sessionTokenHash,
          status: "Active",
          verified_at: now.toISOString(),
          expires_at: params.sessionExpiresAt,
        })
        .eq("id", existing.id)
        .eq("status", "NonceIssued")
        .select("*")
        .maybeSingle();

      if (error || !updated) return { ok: false, reason: "NONCE_RACE_LOST" };
      return { ok: true, session: mapWalletSession(updated) };
    }

    return withLocalTx((db) => {
      const rec = db.walletSessions.find((s) => s.nonce === params.nonce);
      if (!rec) return { ok: false, reason: "NONCE_NOT_FOUND" };
      if (rec.status !== "NonceIssued") return { ok: false, reason: "NONCE_ALREADY_USED" };
      if (rec.walletAddress !== wallet) return { ok: false, reason: "WALLET_MISMATCH" };
      if (new Date(rec.expiresAt).getTime() <= now.getTime()) {
        rec.status = "Expired";
        return { ok: false, reason: "NONCE_EXPIRED" };
      }
      rec.userId = params.userId;
      rec.sessionTokenHash = params.sessionTokenHash;
      rec.status = "Active";
      rec.verifiedAt = now.toISOString();
      rec.expiresAt = params.sessionExpiresAt;
      return { ok: true, session: rec };
    });
  },

  async findSessionByTokenHash(tokenHash: string): Promise<{
    session: WalletSessionRecord;
    user: UserRecord;
  } | null> {
    const sb = getSupabaseAdmin();
    const now = Date.now();

    if (sb) {
      const { data: sess } = await sb
        .from("wallet_sessions")
        .select("*")
        .eq("session_token_hash", tokenHash)
        .eq("status", "Active")
        .maybeSingle();
      if (!sess || !sess.user_id) return null;
      if (new Date(sess.expires_at).getTime() <= now) return null;
      const { data: usr } = await sb
        .from("users")
        .select("*")
        .eq("id", sess.user_id)
        .maybeSingle();
      if (!usr) return null;
      return {
        session: mapWalletSession(sess),
        user: {
          id: usr.id,
          walletAddress: usr.wallet_address,
          createdAt: usr.created_at,
          lastLoginAt: usr.last_login_at,
        },
      };
    }

    const db = await readLocalSnapshot();
    const sess = db.walletSessions.find(
      (s) => s.sessionTokenHash === tokenHash && s.status === "Active"
    );
    if (!sess || !sess.userId) return null;
    if (new Date(sess.expiresAt).getTime() <= now) return null;
    const user = db.users.find((u) => u.id === sess.userId);
    if (!user) return null;
    return { session: sess, user };
  },

  async revokeSessionByTokenHash(tokenHash: string): Promise<void> {
    const sb = getSupabaseAdmin();
    const nowIso = new Date().toISOString();
    if (sb) {
      await sb
        .from("wallet_sessions")
        .update({ status: "Revoked", revoked_at: nowIso })
        .eq("session_token_hash", tokenHash);
      return;
    }
    await withLocalTx((db) => {
      const sess = db.walletSessions.find((s) => s.sessionTokenHash === tokenHash);
      if (sess) {
        sess.status = "Revoked";
        sess.revokedAt = nowIso;
      }
    });
  },

  async getOrInitTokenAccess(userId: string, walletAddress: string): Promise<TokenAccessRecord> {
    const env = getServerEnv();
    const wallet = walletAddress.trim();
    const sb = getSupabaseAdmin();

    if (sb) {
      const { data } = await sb
        .from("token_access")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();
      if (data) return mapTokenAccess(data);

      const initial = {
        user_id: userId,
        wallet_address: wallet,
        chain_id: Number.parseInt(env.NEXT_PUBLIC_CHAIN_ID || "101", 10) || 101,
        intp_balance_raw: "0",
        tier: "BASE",
        included_slots: env.INTP_BASE_AGENT_LIMIT,
        fee_bps: env.PROTOCOL_BASE_FEE_BPS,
        block_number: null,
        is_verified_onchain: false,
      };
      const { data: inserted, error } = await sb
        .from("token_access")
        .upsert(initial, { onConflict: "user_id" })
        .select("*")
        .single();
      if (error || !inserted) throw new Error(error?.message || "Failed to init token_access");
      return mapTokenAccess(inserted);
    }

    return withLocalTx((db) => {
      let rec = db.tokenAccess.find((t) => t.userId === userId);
      if (!rec) {
        rec = {
          userId,
          walletAddress: wallet,
          chainId: Number.parseInt(env.NEXT_PUBLIC_CHAIN_ID || "101", 10) || 101,
          intpBalanceRaw: "0",
          tier: "BASE",
          includedSlots: env.INTP_BASE_AGENT_LIMIT,
          feeBps: env.PROTOCOL_BASE_FEE_BPS,
          blockNumber: null,
          isVerifiedOnchain: false,
          checkedAt: new Date().toISOString(),
        };
        db.tokenAccess.push(rec);
      }
      return rec;
    });
  },

  async saveTokenAccess(record: TokenAccessRecord): Promise<TokenAccessRecord> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from("token_access")
        .upsert(
          {
            user_id: record.userId,
            wallet_address: record.walletAddress.trim(),
            chain_id: record.chainId,
            intp_balance_raw: record.intpBalanceRaw,
            tier: record.tier,
            included_slots: record.includedSlots,
            fee_bps: record.feeBps,
            block_number: record.blockNumber,
            is_verified_onchain: record.isVerifiedOnchain,
            checked_at: record.checkedAt,
          },
          { onConflict: "user_id" }
        )
        .select("*")
        .single();
      if (error || !data) throw new Error(error?.message || "Failed to update token_access");
      return mapTokenAccess(data);
    }

    return withLocalTx((db) => {
      const idx = db.tokenAccess.findIndex((t) => t.userId === record.userId);
      if (idx >= 0) db.tokenAccess[idx] = record;
      else db.tokenAccess.push(record);
      return record;
    });
  },

  async getSlotQuotaState(userId: string, walletAddress: string): Promise<SlotQuotaState> {
    const access = await this.getOrInitTokenAccess(userId, walletAddress);
    const now = Date.now();
    const soonWindow = now + 5 * 24 * 3600 * 1000;
    const sb = getSupabaseAdmin();

    if (sb) {
      const [{ data: ents }, { count: usedCount }] = await Promise.all([
        sb
          .from("agent_slot_entitlements")
          .select("*")
          .eq("user_id", userId)
          .eq("status", "Active")
          .gt("expires_at", new Date(now).toISOString()),
        sb
          .from("agents")
          .select("*", { count: "exact", head: true })
          .eq("owner_user_id", userId)
          .in("status", [...SLOT_CONSUMING_STATUSES]),
      ]);

      const activeEnts = (ents ?? []).map(mapEntitlement);
      const paidActiveSlots = activeEnts.reduce((acc, e) => acc + e.slotsGranted, 0);
      const usedSlots = usedCount ?? 0;
      const totalSlots = access.includedSlots + paidActiveSlots;
      return {
        usedSlots,
        includedSlots: access.includedSlots,
        paidActiveSlots,
        totalSlots,
        availableSlots: Math.max(0, totalSlots - usedSlots),
        tier: access.tier,
        feeBps: access.feeBps,
        expiringSoonEntitlements: activeEnts.filter(
          (e) => new Date(e.expiresAt).getTime() <= soonWindow
        ),
      };
    }

    const db = await readLocalSnapshot();
    const activeEnts = db.slotEntitlements.filter(
      (e) =>
        e.userId === userId &&
        e.status === "Active" &&
        new Date(e.expiresAt).getTime() > now
    );
    const paidActiveSlots = activeEnts.reduce((acc, e) => acc + e.slotsGranted, 0);
    const usedSlots = db.agents.filter(
      (a) =>
        a.ownerUserId === userId &&
        (SLOT_CONSUMING_STATUSES as readonly string[]).includes(a.status)
    ).length;
    const totalSlots = access.includedSlots + paidActiveSlots;

    return {
      usedSlots,
      includedSlots: access.includedSlots,
      paidActiveSlots,
      totalSlots,
      availableSlots: Math.max(0, totalSlots - usedSlots),
      tier: access.tier,
      feeBps: access.feeBps,
      expiringSoonEntitlements: activeEnts.filter(
        (e) => new Date(e.expiresAt).getTime() <= soonWindow
      ),
    };
  },

  async createDraftAgent(
    input: Omit<AgentRecord, "id" | "status" | "createdAt" | "updatedAt">
  ): Promise<AgentRecord> {
    const sb = getSupabaseAdmin();
    const nowIso = new Date().toISOString();

    if (sb) {
      const { data, error } = await sb
        .from("agents")
        .insert({
          owner_user_id: input.ownerUserId,
          owner_wallet: input.ownerWallet.trim(),
          name: input.name,
          side: input.side,
          status: "Draft",
          chain_id: input.chainId,
          base_token_address: input.baseTokenAddress.trim(),
          base_token_symbol: input.baseTokenSymbol,
          base_token_decimals: input.baseTokenDecimals,
          quote_token_address: input.quoteTokenAddress.trim(),
          quote_token_symbol: input.quoteTokenSymbol,
          quote_token_decimals: input.quoteTokenDecimals,
          quantity_raw: input.quantityRaw,
          limit_quote_raw: input.limitQuoteRaw,
          strategy: input.strategy,
          max_rounds: input.maxRounds,
          designated_counterparty: input.designatedCounterparty
            ? input.designatedCounterparty.trim()
            : null,
          public_visibility: input.publicVisibility,
          expires_at: input.expiresAt,
        })
        .select("*")
        .single();
      if (error || !data) throw new Error(error?.message || "Failed to create draft agent");
      return mapAgent(data);
    }

    return withLocalTx((db) => {
      const agent: AgentRecord = {
        ...input,
        id: crypto.randomUUID(),
        ownerWallet: input.ownerWallet.trim(),
        baseTokenAddress: input.baseTokenAddress.trim(),
        quoteTokenAddress: input.quoteTokenAddress.trim(),
        designatedCounterparty: input.designatedCounterparty
          ? input.designatedCounterparty.trim()
          : null,
        status: "Draft",
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.agents.push(agent);
      return agent;
    });
  },

  async activateAgentAtomic(
    agentId: string,
    userId: string
  ): Promise<{
    ok: boolean;
    reason: string;
    usedSlots: number;
    totalSlots: number;
    agent?: AgentRecord;
  }> {
    const env = getServerEnv();
    const sb = getSupabaseAdmin();

    if (sb) {
      const { data, error } = await sb.rpc("activate_agent_atomic", {
        p_agent_id: agentId,
        p_user_id: userId,
        p_base_slots: env.INTP_BASE_AGENT_LIMIT,
      });
      if (error) throw new Error(error.message);
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.success) {
        return {
          ok: false,
          reason: row?.reason || "ACTIVATION_FAILED",
          usedSlots: row?.used_slots ?? 0,
          totalSlots: row?.total_slots ?? env.INTP_BASE_AGENT_LIMIT,
        };
      }
      const { data: ag } = await sb.from("agents").select("*").eq("id", agentId).single();
      return {
        ok: true,
        reason: "ACTIVATED",
        usedSlots: row.used_slots,
        totalSlots: row.total_slots,
        agent: ag ? mapAgent(ag) : undefined,
      };
    }

    return withLocalTx((db) => {
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const agent = db.agents.find((a) => a.id === agentId && a.ownerUserId === userId);
      if (!agent) {
        return { ok: false, reason: "AGENT_NOT_FOUND", usedSlots: 0, totalSlots: 0 };
      }
      if (new Date(agent.expiresAt).getTime() <= now) {
        agent.status = "Expired";
        agent.updatedAt = nowIso;
        return { ok: false, reason: "AGENT_EXPIRED", usedSlots: 0, totalSlots: 0 };
      }
      if (!["Draft", "Paused", "Active"].includes(agent.status)) {
        return {
          ok: false,
          reason: `CANNOT_ACTIVATE_FROM_${agent.status.toUpperCase()}`,
          usedSlots: 0,
          totalSlots: 0,
        };
      }

      const access = db.tokenAccess.find((t) => t.userId === userId);
      const included = access?.includedSlots ?? env.INTP_BASE_AGENT_LIMIT;
      const feeBps = access?.feeBps ?? env.PROTOCOL_BASE_FEE_BPS;
      const paid = db.slotEntitlements
        .filter(
          (e) =>
            e.userId === userId &&
            e.status === "Active" &&
            new Date(e.expiresAt).getTime() > now
        )
        .reduce((acc, e) => acc + e.slotsGranted, 0);
      const totalSlots = included + paid;

      const activeOthers = db.agents.filter(
        (a) =>
          a.ownerUserId === userId &&
          a.id !== agentId &&
          (SLOT_CONSUMING_STATUSES as readonly string[]).includes(a.status)
      ).length;

      if (activeOthers >= totalSlots) {
        return {
          ok: false,
          reason: "SLOT_QUOTA_EXCEEDED",
          usedSlots: activeOthers,
          totalSlots,
        };
      }

      agent.status = "Active";
      agent.updatedAt = nowIso;

      const pairKey = `${agent.chainId}:${agent.baseTokenAddress}:${agent.quoteTokenAddress}`;
      const existingIntent = db.intents.find((i) => i.agentId === agent.id);
      if (existingIntent) {
        existingIntent.status = "Open";
        existingIntent.quantityRaw = agent.quantityRaw;
        existingIntent.limitQuoteRaw = agent.limitQuoteRaw;
        existingIntent.assumedFeeBps = feeBps;
        existingIntent.expiresAt = agent.expiresAt;
        existingIntent.updatedAt = nowIso;
      } else {
        db.intents.push({
          id: crypto.randomUUID(),
          agentId: agent.id,
          ownerUserId: agent.ownerUserId,
          side: agent.side,
          pairKey,
          chainId: agent.chainId,
          baseTokenAddress: agent.baseTokenAddress,
          quoteTokenAddress: agent.quoteTokenAddress,
          quantityRaw: agent.quantityRaw,
          limitQuoteRaw: agent.limitQuoteRaw,
          assumedFeeBps: feeBps,
          designatedCounterparty: agent.designatedCounterparty,
          status: "Open",
          expiresAt: agent.expiresAt,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      db.agentEvents.push({
        id: crypto.randomUUID(),
        agentId: agent.id,
        negotiationId: null,
        ownerUserId: agent.ownerUserId,
        eventType: "AGENT_ACTIVATED",
        visibility: agent.publicVisibility ? "PUBLIC" : "OWNER",
        payload: { side: agent.side, pair: `${agent.baseTokenSymbol}/${agent.quoteTokenSymbol}` },
        createdAt: nowIso,
      });

      return {
        ok: true,
        reason: "ACTIVATED",
        usedSlots: activeOthers + 1,
        totalSlots,
        agent,
      };
    });
  },

  async transitionAgentLifecycle(params: {
    agentId: string;
    userId: string;
    action: "PAUSE" | "CANCEL";
  }): Promise<{ ok: boolean; reason?: string; agent?: AgentRecord }> {
    const sb = getSupabaseAdmin();
    const nowIso = new Date().toISOString();

    if (sb) {
      const { data: ag } = await sb
        .from("agents")
        .select("*")
        .eq("id", params.agentId)
        .eq("owner_user_id", params.userId)
        .maybeSingle();
      if (!ag) return { ok: false, reason: "AGENT_NOT_FOUND" };
      if (["Settling", "Completed", "Cancelled"].includes(ag.status)) {
        return { ok: false, reason: `CANNOT_${params.action}_IN_${ag.status}` };
      }
      const nextStatus = params.action === "PAUSE" ? "Paused" : "Cancelled";
      const nextIntentStatus = params.action === "PAUSE" ? "Paused" : "Closed";
      const { data: updated, error } = await sb
        .from("agents")
        .update({ status: nextStatus, updated_at: nowIso })
        .eq("id", params.agentId)
        .select("*")
        .single();
      if (error || !updated) return { ok: false, reason: error?.message || "UPDATE_FAILED" };
      await sb
        .from("intents")
        .update({ status: nextIntentStatus, updated_at: nowIso })
        .eq("agent_id", params.agentId);

      // Tear down any un-escrowed agreements & staged PendingEscrow orders for BOTH sides, and release counterparty agent
      const { data: openAgs } = await sb
        .from("agreements")
        .select("*")
        .or(`seller_agent_id.eq.${params.agentId},buyer_agent_id.eq.${params.agentId}`)
        .in("status", ["AwaitingApproval", "ApprovedForEscrow"]);

      if (openAgs && openAgs.length > 0) {
        const agIds = openAgs.map((a) => String(a.id));
        const counterpartyAgentIds = openAgs.map((a) =>
          String(a.seller_agent_id) === params.agentId
            ? String(a.buyer_agent_id)
            : String(a.seller_agent_id)
        );
        await sb.from("orders").delete().in("agreement_id", agIds).eq("status", "PendingEscrow");
        await sb.from("agreements").delete().in("id", agIds);
        if (counterpartyAgentIds.length > 0) {
          await sb
            .from("agents")
            .update({ status: "Active", updated_at: nowIso })
            .in("id", counterpartyAgentIds)
            .in("status", ["Awaiting Approval", "Negotiating", "Matching"]);
          await sb
            .from("intents")
            .update({ status: "Open", updated_at: nowIso })
            .in("agent_id", counterpartyAgentIds);
        }
      }

      const { data: openNegs } = await sb
        .from("negotiations")
        .select("*")
        .or(`seller_agent_id.eq.${params.agentId},buyer_agent_id.eq.${params.agentId}`)
        .in("status", ["Active", "Agreed"]);
      if (openNegs && openNegs.length > 0) {
        // Only mark Agreed negotiations Failed if their agreement was not already Escrowed/Settled
        const activeNegIds = openNegs
          .filter((n) => n.status === "Active" || (openAgs ?? []).some((a) => String(a.negotiation_id) === String(n.id)))
          .map((n) => String(n.id));
        if (activeNegIds.length > 0) {
          await sb
            .from("negotiations")
            .update({
              status: "Rejected",
              active_turn: "NONE",
              updated_at: nowIso,
            })
            .in("id", activeNegIds);
        }
      }

      return { ok: true, agent: mapAgent(updated) };
    }

    return withLocalTx((db) => {
      const ag = db.agents.find(
        (a) => a.id === params.agentId && a.ownerUserId === params.userId
      );
      if (!ag) return { ok: false, reason: "AGENT_NOT_FOUND" };
      if (["Settling", "Completed", "Cancelled"].includes(ag.status)) {
        return { ok: false, reason: `CANNOT_${params.action}_IN_${ag.status}` };
      }
      ag.status = params.action === "PAUSE" ? "Paused" : "Cancelled";
      ag.updatedAt = nowIso;
      const intent = db.intents.find((i) => i.agentId === ag.id);
      if (intent) {
        intent.status = params.action === "PAUSE" ? "Paused" : "Closed";
        intent.updatedAt = nowIso;
      }

      // Tear down any un-escrowed deals (AwaitingApproval / ApprovedForEscrow + PendingEscrow order) for BOTH sides
      const revokedAgIds = new Set<string>();
      const revokedNegIds = new Set<string>();
      const counterpartyIdsToRelease = new Set<string>();

      for (const deal of db.agreements) {
        if (deal.sellerAgentId !== ag.id && deal.buyerAgentId !== ag.id) continue;
        const linkedOrd = db.orders.find((o) => o.agreementId === deal.id);
        const isLockedOnChain =
          deal.status === "Escrowed" ||
          deal.status === "Settled" ||
          linkedOrd?.status === "Escrowed" ||
          linkedOrd?.status === "Fulfilled";
        if (!isLockedOnChain) {
          revokedAgIds.add(deal.id);
          revokedNegIds.add(deal.negotiationId);
          counterpartyIdsToRelease.add(
            deal.sellerAgentId === ag.id ? deal.buyerAgentId : deal.sellerAgentId
          );
        }
      }

      if (revokedAgIds.size > 0) {
        db.orders = db.orders.filter(
          (o) => !(revokedAgIds.has(o.agreementId) && o.status === "PendingEscrow")
        );
        db.agreements = db.agreements.filter((a) => !revokedAgIds.has(a.id));
      }

      for (const neg of db.negotiations) {
        if (neg.sellerAgentId !== ag.id && neg.buyerAgentId !== ag.id) continue;
        if (neg.status === "Active" || revokedNegIds.has(neg.id)) {
          neg.status = "Rejected";
          neg.activeTurn = "NONE";
          neg.updatedAt = nowIso;
          const m = db.matches.find((mt) => mt.id === neg.matchId);
          if (m) m.status = "Rejected";
          counterpartyIdsToRelease.add(
            neg.sellerAgentId === ag.id ? neg.buyerAgentId : neg.sellerAgentId
          );
        }
      }

      // Release counterparty agent back into Active discovery so it is not stuck
      const nowMs = Date.now();
      for (const cpId of counterpartyIdsToRelease) {
        const cp = db.agents.find((a) => a.id === cpId);
        if (
          cp &&
          ["Negotiating", "Agreement Found", "Awaiting Approval"].includes(cp.status)
        ) {
          const expired = new Date(cp.expiresAt).getTime() <= nowMs;
          cp.status = expired ? "Expired" : "Active";
          cp.updatedAt = nowIso;
          const cpIntent = db.intents.find((i) => i.agentId === cp.id);
          if (cpIntent) {
            cpIntent.status = expired ? "Expired" : "Open";
            cpIntent.updatedAt = nowIso;
          }
        }
      }

      db.agentEvents.push({
        id: crypto.randomUUID(),
        agentId: ag.id,
        negotiationId: null,
        ownerUserId: ag.ownerUserId,
        eventType: params.action === "PAUSE" ? "AGENT_PAUSED" : "AGENT_CANCELLED",
        visibility: "OWNER",
        payload: { status: ag.status, revokedDeals: revokedAgIds.size },
        createdAt: nowIso,
      });
      return { ok: true, agent: ag };
    });
  },

  async listUserAgents(userId: string): Promise<AgentRecord[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from("agents")
        .select("*")
        .eq("owner_user_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []).map(mapAgent);
    }
    const db = await readLocalSnapshot();
    return db.agents
      .filter((a) => a.ownerUserId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getPublicNetworkSnapshot(): Promise<{
    agents: PublicAgentView[];
    activeNegotiationLinks: Array<{
      id: string;
      sellerAgentId: string;
      buyerAgentId: string;
      pair: string;
      currentRound: number;
      maxRounds: number;
      status: string;
    }>;
    recentNegotiations: Array<{
      id: string;
      pair: string;
      baseTokenSymbol: string;
      baseTokenDecimals: number;
      quoteTokenSymbol: string;
      quoteTokenDecimals: number;
      quantityRaw: string;
      feeBps: number;
      currentRound: number;
      maxRounds: number;
      status: string;
      agreedQuoteGrossRaw: string | null;
      updatedAt: string;
      turns: Array<{
        id: string;
        roundNumber: number;
        actorSide: string;
        eventCode: string;
        proposedQuoteGrossRaw: string | null;
        protocolFeeRaw: string | null;
        sellerNetRaw: string | null;
        rationalePublic: string;
        aiMode: string;
        createdAt: string;
      }>;
    }>;
  }> {
    const sb = getSupabaseAdmin();
    const now = Date.now();

    if (sb) {
      const [{ data: agRows }, { data: negRows }] = await Promise.all([
        sb.rpc("get_public_network_snapshot"),
        sb
          .from("negotiations")
          .select("*")
          .in("status", ["Active", "Agreed"])
          .order("updated_at", { ascending: false })
          .limit(50),
      ]);

      const agents: PublicAgentView[] = (agRows ?? []).map((r: Record<string, unknown>) => ({
        id: String(r.agent_id),
        name: String(r.name),
        side: r.side as "BUY" | "SELL",
        status: r.status as PublicAgentView["status"],
        chainId: Number(r.chain_id),
        baseTokenSymbol: String(r.base_token_symbol),
        baseTokenDecimals: Number(r.base_token_decimals),
        quoteTokenSymbol: String(r.quote_token_symbol),
        quoteTokenDecimals: Number(r.quote_token_decimals),
        quantityRaw: String(r.quantity_raw),
        expiresAt: String(r.expires_at),
        createdAt: String(r.created_at),
      }));

      const publicIds = new Set(agents.map((a) => a.id));
      const activeNegotiationLinks = (negRows ?? [])
        .filter(
          (n) =>
            publicIds.has(String(n.seller_agent_id)) &&
            publicIds.has(String(n.buyer_agent_id))
        )
        .map((n) => ({
          id: String(n.id),
          sellerAgentId: String(n.seller_agent_id),
          buyerAgentId: String(n.buyer_agent_id),
          pair: `${n.base_token_symbol}/${n.quote_token_symbol}`,
          currentRound: Number(n.current_round),
          maxRounds: Number(n.max_rounds),
          status: String(n.status),
        }));

      return { agents, activeNegotiationLinks, recentNegotiations: [] };
    }

    const db = await readLocalSnapshot();
    const agents: PublicAgentView[] = db.agents
      .filter(
        (a) =>
          a.publicVisibility &&
          new Date(a.expiresAt).getTime() > now &&
          (SLOT_CONSUMING_STATUSES as readonly string[]).includes(a.status)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => ({
        // STRICT PUBLIC PROJECTION: never expose limitQuoteRaw or strategy!
        id: a.id,
        name: a.name,
        side: a.side,
        status: a.status,
        chainId: a.chainId,
        baseTokenAddress: a.baseTokenAddress,
        baseTokenSymbol: a.baseTokenSymbol,
        baseTokenDecimals: a.baseTokenDecimals,
        quoteTokenAddress: a.quoteTokenAddress,
        quoteTokenSymbol: a.quoteTokenSymbol,
        quoteTokenDecimals: a.quoteTokenDecimals,
        quantityRaw: a.quantityRaw,
        expiresAt: a.expiresAt,
        createdAt: a.createdAt,
      }));

    const publicIds = new Set(agents.map((a) => a.id));
    const activeNegotiationLinks = db.negotiations
      .filter(
        (n) =>
          (n.status === "Active" || n.status === "Agreed") &&
          publicIds.has(n.sellerAgentId) &&
          publicIds.has(n.buyerAgentId)
      )
      .map((n) => ({
        id: n.id,
        sellerAgentId: n.sellerAgentId,
        buyerAgentId: n.buyerAgentId,
        pair: `${n.baseTokenSymbol}/${n.quoteTokenSymbol}`,
        currentRound: n.currentRound,
        maxRounds: n.maxRounds,
        status: n.status,
      }));

    const publicNegSet = new Set(activeNegotiationLinks.map((l) => l.id));
    const recentNegotiations = db.negotiations
      .filter((n) => publicNegSet.has(n.id))
      .slice(0, 10)
      .map((n) => ({
        id: n.id,
        pair: `${n.baseTokenSymbol}/${n.quoteTokenSymbol}`,
        baseTokenSymbol: n.baseTokenSymbol,
        baseTokenDecimals: n.baseTokenDecimals,
        quoteTokenSymbol: n.quoteTokenSymbol,
        quoteTokenDecimals: n.quoteTokenDecimals,
        quantityRaw: n.quantityRaw,
        feeBps: n.feeBps,
        currentRound: n.currentRound,
        maxRounds: n.maxRounds,
        status: n.status,
        agreedQuoteGrossRaw:
          db.agreements.find((a) => a.negotiationId === n.id)?.quoteGrossRaw ?? null,
        updatedAt: n.updatedAt,
        turns: db.negotiationMessages
          .filter((m) => m.negotiationId === n.id)
          .map((m) => ({
            id: m.id,
            roundNumber: m.roundNumber,
            actorSide: m.actorSide,
            eventCode: m.eventCode,
            proposedQuoteGrossRaw: m.proposedQuoteGrossRaw,
            protocolFeeRaw: m.protocolFeeRaw,
            sellerNetRaw: m.sellerNetRaw,
            rationalePublic: m.rationalePublic,
            aiMode: m.aiMode,
            createdAt: m.createdAt,
          })),
      }));

    return { agents, activeNegotiationLinks, recentNegotiations };
  },
};

function mapWalletSession(row: Record<string, unknown>): WalletSessionRecord {
  return {
    id: String(row.id),
    userId: row.user_id ? String(row.user_id) : null,
    walletAddress: String(row.wallet_address),
    nonce: String(row.nonce),
    chainId: Number(row.chain_id),
    sessionTokenHash: row.session_token_hash ? String(row.session_token_hash) : null,
    status: row.status as WalletSessionRecord["status"],
    isSimulation: Boolean(row.is_simulation),
    expiresAt: String(row.expires_at),
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
    revokedAt: row.revoked_at ? String(row.revoked_at) : null,
    createdAt: String(row.created_at),
  };
}

function mapTokenAccess(row: Record<string, unknown>): TokenAccessRecord {
  return {
    userId: String(row.user_id),
    walletAddress: String(row.wallet_address),
    chainId: Number(row.chain_id),
    intpBalanceRaw: String(row.intp_balance_raw),
    tier: row.tier as TokenAccessRecord["tier"],
    includedSlots: Number(row.included_slots),
    feeBps: Number(row.fee_bps),
    blockNumber: row.block_number !== null && row.block_number !== undefined ? Number(row.block_number) : null,
    isVerifiedOnchain: Boolean(row.is_verified_onchain),
    checkedAt: String(row.checked_at),
  };
}

export function mapAgent(row: Record<string, unknown>): AgentRecord {
  return {
    id: String(row.id),
    ownerUserId: String(row.owner_user_id),
    ownerWallet: String(row.owner_wallet),
    name: String(row.name),
    side: row.side as AgentRecord["side"],
    status: row.status as AgentRecord["status"],
    chainId: Number(row.chain_id),
    baseTokenAddress: String(row.base_token_address),
    baseTokenSymbol: String(row.base_token_symbol),
    baseTokenDecimals: Number(row.base_token_decimals),
    quoteTokenAddress: String(row.quote_token_address),
    quoteTokenSymbol: String(row.quote_token_symbol),
    quoteTokenDecimals: Number(row.quote_token_decimals),
    quantityRaw: String(row.quantity_raw),
    limitQuoteRaw: String(row.limit_quote_raw),
    strategy: row.strategy as AgentRecord["strategy"],
    maxRounds: Number(row.max_rounds),
    designatedCounterparty: row.designated_counterparty ? String(row.designated_counterparty) : null,
    publicVisibility: Boolean(row.public_visibility),
    expiresAt: String(row.expires_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapEntitlement(row: Record<string, unknown>): AgentSlotEntitlementRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    paymentId: String(row.payment_id),
    slotsGranted: Number(row.slots_granted),
    startsAt: String(row.starts_at),
    expiresAt: String(row.expires_at),
    status: row.status as AgentSlotEntitlementRecord["status"],
    createdAt: String(row.created_at),
  };
}
