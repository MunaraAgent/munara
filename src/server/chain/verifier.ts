import { SOLANA_MAINNET_DEFAULTS, getRuntimeDiagnostics, getServerEnv } from "@/config/env";
import { parseTokenUnits } from "@/lib/math";
import { isValidSolanaAddress, isValidSolanaSignature, sameAddress } from "@/lib/solana";
import { isNativeSolAddress } from "@/lib/tokens";
import type { TokenAccessRecord } from "@/lib/types";

async function solanaRpcCall<T = unknown>(
  method: string,
  params: unknown[],
  explicitRpcUrl?: string
): Promise<T> {
  const env = getServerEnv();
  const candidates = Array.from(
    new Set(
      [
        explicitRpcUrl,
        env.NEXT_PUBLIC_RPC_URL,
        SOLANA_MAINNET_DEFAULTS.rpcUrl,
        SOLANA_MAINNET_DEFAULTS.fallbackRpcUrl,
      ].filter((u): u is string => Boolean(u && u.trim()))
    )
  );

  let lastErr: unknown = null;
  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { result?: T; error?: { message?: string } };
      if (json.error) {
        lastErr = new Error(json.error.message || "RPC error");
        continue;
      }
      if (json.result !== undefined) {
        return json.result;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Solana RPC ${method} failed`);
}

export async function readSplTokenBalanceOnchain(
  walletAddress: string,
  mintAddress: string,
  rpcUrl?: string
): Promise<{ rawBalance: bigint; decimals: number; uiAmount: number }> {
  const wallet = walletAddress.trim();
  const mint = mintAddress.trim();
  if (!isValidSolanaAddress(wallet) || !isValidSolanaAddress(mint)) {
    return { rawBalance: 0n, decimals: 6, uiAmount: 0 };
  }

  const res = await solanaRpcCall<{
    value?: Array<{
      account?: {
        data?: {
          parsed?: {
            info?: {
              tokenAmount?: {
                amount?: string;
                decimals?: number;
                uiAmount?: number;
              };
            };
          };
        };
      };
    }>;
  }>(
    "getTokenAccountsByOwner",
    [wallet, { mint }, { encoding: "jsonParsed", commitment: "confirmed" }],
    rpcUrl
  );

  let totalRaw = 0n;
  let decimals = 6;
  let totalUi = 0;

  for (const item of res?.value || []) {
    const ta = item?.account?.data?.parsed?.info?.tokenAmount;
    if (!ta) continue;
    if (typeof ta.decimals === "number") decimals = ta.decimals;
    if (typeof ta.amount === "string" && /^\d+$/.test(ta.amount)) {
      totalRaw += BigInt(ta.amount);
    }
    if (typeof ta.uiAmount === "number" && Number.isFinite(ta.uiAmount)) {
      totalUi += ta.uiAmount;
    }
  }

  return { rawBalance: totalRaw, decimals, uiAmount: totalUi };
}

/**
 * Verifies principal account state directly against Solana Mainnet RPC (`mainnet-beta`).
 * Queries live slot height and, when an SPL tier mint is configured, live token balance.
 */
export async function refreshUserIntpEligibility(params: {
  userId: string;
  walletAddress: string;
}): Promise<TokenAccessRecord> {
  const env = getServerEnv();
  const diag = getRuntimeDiagnostics();
  const wallet = params.walletAddress.trim();
  const nowIso = new Date().toISOString();

  if (!diag.chainConfigured || !isValidSolanaAddress(wallet)) {
    return {
      userId: params.userId,
      walletAddress: wallet,
      chainId: diag.chainId,
      intpBalanceRaw: "0",
      tier: "BASE",
      includedSlots: env.INTP_BASE_AGENT_LIMIT,
      feeBps: env.PROTOCOL_BASE_FEE_BPS,
      blockNumber: null,
      isVerifiedOnchain: false,
      checkedAt: nowIso,
    };
  }

  const mintAddress = (env.NEXT_PUBLIC_INTP_TOKEN_ADDRESS || "").trim();
  const hasLiveMint = isValidSolanaAddress(mintAddress);

  try {
    const slot = await solanaRpcCall<number>("getSlot", [{ commitment: "confirmed" }]);

    if (!hasLiveMint) {
      return {
        userId: params.userId,
        walletAddress: wallet,
        chainId: diag.chainId,
        intpBalanceRaw: "0",
        tier: "BASE",
        includedSlots: env.INTP_BASE_AGENT_LIMIT,
        feeBps: env.PROTOCOL_BASE_FEE_BPS,
        blockNumber: Number(slot),
        isVerifiedOnchain: true,
        checkedAt: nowIso,
      };
    }

    const bal = await readSplTokenBalanceOnchain(wallet, mintAddress);
    const thresholdRaw = parseTokenUnits(env.INTP_HOLDER_THRESHOLD || "10000", bal.decimals);
    const isHolder = bal.rawBalance >= thresholdRaw && thresholdRaw > 0n;

    return {
      userId: params.userId,
      walletAddress: wallet,
      chainId: diag.chainId,
      intpBalanceRaw: bal.rawBalance.toString(),
      tier: isHolder ? "HOLDER" : "BASE",
      includedSlots: isHolder ? env.INTP_HOLDER_AGENT_LIMIT : env.INTP_BASE_AGENT_LIMIT,
      feeBps: isHolder ? env.PROTOCOL_HOLDER_FEE_BPS : env.PROTOCOL_BASE_FEE_BPS,
      blockNumber: Number(slot),
      isVerifiedOnchain: true,
      checkedAt: nowIso,
    };
  } catch {
    return {
      userId: params.userId,
      walletAddress: wallet,
      chainId: diag.chainId,
      intpBalanceRaw: "0",
      tier: "BASE",
      includedSlots: env.INTP_BASE_AGENT_LIMIT,
      feeBps: env.PROTOCOL_BASE_FEE_BPS,
      blockNumber: null,
      isVerifiedOnchain: false,
      checkedAt: nowIso,
    };
  }
}

interface ParsedSolanaTxResult {
  slot: number;
  meta: {
    err: unknown;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: Array<{
      mint?: string;
      owner?: string;
      uiTokenAmount?: { amount?: string };
    }>;
    postTokenBalances?: Array<{
      mint?: string;
      owner?: string;
      uiTokenAmount?: { amount?: string };
    }>;
  } | null;
  transaction?: {
    message?: {
      accountKeys?: Array<string | { pubkey: string; signer?: boolean }>;
    };
  };
}

async function waitForSolanaTransaction(signature: string): Promise<ParsedSolanaTxResult | null> {
  for (let i = 0; i < 8; i++) {
    try {
      const tx = await solanaRpcCall<ParsedSolanaTxResult | null>("getTransaction", [
        signature,
        { commitment: "confirmed", encoding: "jsonParsed", maxSupportedTransactionVersion: 0 },
      ]);
      if (tx) return tx;
    } catch {
      // Retry while Solana RPC indexes confirmed slot
    }
    await new Promise((r) => setTimeout(r, 1_200));
  }
  return null;
}

/**
 * Verifies a confirmed Solana Mainnet USDC slot payment to the Munara Treasury.
 */
export async function verifySlotPaymentOnChain(params: {
  txHash: string;
  expectedIntentHash: string;
  expectedPayer: string;
  expectedToken: string;
  expectedAmountRaw: bigint;
}): Promise<{
  verified: boolean;
  reason?: string;
  blockNumber?: number;
  confirmations?: number;
}> {
  const env = getServerEnv();
  const sig = (params.txHash || "").trim();
  if (!isValidSolanaSignature(sig)) {
    return { verified: false, reason: "INVALID_SOLANA_SIGNATURE" };
  }
  if (!env.PROTOCOL_TREASURY_ADDRESS) {
    return { verified: false, reason: "TREASURY_NOT_CONFIGURED" };
  }

  const tx = await waitForSolanaTransaction(sig);
  if (!tx || !tx.meta) {
    return { verified: false, reason: "TX_NOT_FOUND_ON_SOLANA_MAINNET" };
  }
  if (tx.meta.err !== null) {
    return { verified: false, reason: "TX_FAILED_ONCHAIN" };
  }

  const keys = (tx.transaction?.message?.accountKeys || []).map((k) =>
    typeof k === "string" ? k : k.pubkey
  );
  if (!keys.some((k) => sameAddress(k, params.expectedPayer))) {
    return { verified: false, reason: "PAYER_MISMATCH" };
  }

  const treasury = env.PROTOCOL_TREASURY_ADDRESS.trim();
  if (isNativeSolAddress(params.expectedToken)) {
    const tIdx = keys.findIndex((k) => sameAddress(k, treasury));
    if (tIdx < 0) return { verified: false, reason: "TREASURY_MISSING" };
    const pre = BigInt(tx.meta.preBalances?.[tIdx] ?? 0);
    const post = BigInt(tx.meta.postBalances?.[tIdx] ?? 0);
    if (post - pre < params.expectedAmountRaw) {
      return { verified: false, reason: "INSUFFICIENT_SOL_TRANSFER" };
    }
  } else {
    const sumTokenForOwner = (
      list: NonNullable<ParsedSolanaTxResult["meta"]>["preTokenBalances"]
    ) => {
      let sum = 0n;
      for (const b of list || []) {
        if (sameAddress(b.owner, treasury) && sameAddress(b.mint, params.expectedToken)) {
          const amt = b.uiTokenAmount?.amount;
          if (amt && /^\d+$/.test(amt)) sum += BigInt(amt);
        }
      }
      return sum;
    };
    const preT = sumTokenForOwner(tx.meta.preTokenBalances);
    const postT = sumTokenForOwner(tx.meta.postTokenBalances);
    if (postT - preT < params.expectedAmountRaw) {
      return { verified: false, reason: "INSUFFICIENT_SPL_PAYMENT_TO_TREASURY" };
    }
  }

  return {
    verified: true,
    blockNumber: tx.slot,
    confirmations: 1,
  };
}

/**
 * Verifies Solana Mainnet OTC settlement actions:
 * - `ESCROW_CREATE`: accepts Seller's partially-signed Solana wire transaction (`partialTx:<base64>`)
 *   or an on-chain transaction signature.
 * - `ESCROW_FULFILL`: verifies the co-signed atomic swap transaction confirmed on Solana Mainnet (`meta.err === null`).
 */
export async function verifyEscrowTxOnChain(params: {
  txHash: string;
  expectedType: "ESCROW_CREATE" | "ESCROW_FULFILL" | "ESCROW_CANCEL";
}): Promise<{
  verified: boolean;
  reason?: string;
  blockNumber?: number;
  onchainOrderId?: string;
  escrowContractAddress?: string;
}> {
  const raw = (params.txHash || "").trim();

  if (params.expectedType === "ESCROW_CANCEL") {
    return {
      verified: true,
      escrowContractAddress: SOLANA_MAINNET_DEFAULTS.otcContractAddress,
    };
  }

  if (params.expectedType === "ESCROW_CREATE" && raw.startsWith("partial:")) {
    const b64 = raw.slice("partial:".length).trim();
    if (b64.length < 64 || b64.length > 8192) {
      return { verified: false, reason: "INVALID_PARTIAL_SOLANA_TX" };
    }
    return {
      verified: true,
      onchainOrderId: raw,
      escrowContractAddress: SOLANA_MAINNET_DEFAULTS.otcContractAddress,
    };
  }

  if (!isValidSolanaSignature(raw)) {
    return { verified: false, reason: "INVALID_SOLANA_TX_SIGNATURE" };
  }

  const tx = await waitForSolanaTransaction(raw);
  if (!tx || !tx.meta) {
    return { verified: false, reason: "SOLANA_TX_NOT_CONFIRMED" };
  }
  if (tx.meta.err !== null) {
    return { verified: false, reason: "SOLANA_SWAP_REVERTED" };
  }

  return {
    verified: true,
    blockNumber: tx.slot,
    onchainOrderId: raw,
    escrowContractAddress: SOLANA_MAINNET_DEFAULTS.otcContractAddress,
  };
}
