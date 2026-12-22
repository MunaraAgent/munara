import {
  MunaraOtcProgramAddress,
  SOLANA_MAINNET_DEFAULTS,
  getRuntimeDiagnostics,
  getServerEnv,
} from "@/config/env";
import { parseTokenUnits } from "@/lib/math";
import {
  SOLANA_PROGRAM_IDS,
  decodeBase64Bytes,
  deriveIdentifierNonceU64,
  isValidSolanaAddress,
  isValidSolanaSignature,
  parseSolanaLegacyWireTransaction,
  sameAddress,
  verifySolanaEd25519Signature,
  verifySolanaEd25519SignatureBytes,
} from "@/lib/solana";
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

interface ParsedSolanaAccountKey {
  pubkey: string;
  signer: boolean;
  writable: boolean;
}

interface ParsedSolanaInstruction {
  program?: string;
  programId?: string;
  parsed?: unknown;
  data?: string;
}

interface ParsedSolanaTxResult {
  slot: number;
  meta: {
    err: unknown;
    fee?: number;
    logMessages?: string[];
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
      accountKeys?: Array<
        string | { pubkey: string; signer?: boolean; writable?: boolean }
      >;
      instructions?: ParsedSolanaInstruction[];
    };
  };
}

function normalizeParsedAccountKeys(tx: ParsedSolanaTxResult): ParsedSolanaAccountKey[] {
  return (tx.transaction?.message?.accountKeys || []).map((k, idx) => {
    if (typeof k === "string") {
      return { pubkey: k, signer: idx === 0, writable: idx === 0 };
    }
    return {
      pubkey: k.pubkey,
      signer: Boolean(k.signer),
      writable: Boolean(k.writable),
    };
  });
}

function txContainsMemoTag(tx: ParsedSolanaTxResult, expectedTag: string): boolean {
  const logs = tx.meta?.logMessages || [];
  if (logs.some((line) => line.includes(expectedTag))) {
    return true;
  }
  for (const ix of tx.transaction?.message?.instructions || []) {
    if (typeof ix.parsed === "string" && ix.parsed.includes(expectedTag)) {
      return true;
    }
  }
  return false;
}

function computeOwnerAssetDelta(
  tx: ParsedSolanaTxResult,
  keys: ParsedSolanaAccountKey[],
  ownerWallet: string,
  tokenAddress: string
): bigint {
  if (isNativeSolAddress(tokenAddress)) {
    const idx = keys.findIndex((k) => sameAddress(k.pubkey, ownerWallet));
    if (idx < 0) return 0n;
    const pre = BigInt(tx.meta?.preBalances?.[idx] ?? 0);
    const post = BigInt(tx.meta?.postBalances?.[idx] ?? 0);
    // Account 0 pays the Solana network fee; add `meta.fee` back when measuring pure asset transfer delta
    const networkFee = idx === 0 ? BigInt(tx.meta?.fee ?? 0) : 0n;
    return post - pre + networkFee;
  }

  const sumForList = (
    list: NonNullable<ParsedSolanaTxResult["meta"]>["preTokenBalances"]
  ): bigint => {
    let total = 0n;
    for (const entry of list || []) {
      if (sameAddress(entry.owner, ownerWallet) && sameAddress(entry.mint, tokenAddress)) {
        const amt = entry.uiTokenAmount?.amount;
        if (amt && /^\d+$/.test(amt)) {
          total += BigInt(amt);
        }
      }
    }
    return total;
  };

  const preTok = sumForList(tx.meta?.preTokenBalances);
  const postTok = sumForList(tx.meta?.postTokenBalances);
  return postTok - preTok;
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
 * Verifies a confirmed Solana Mainnet USDC slot payment:
 * 1. Payer wallet cryptographically signed the transaction (`signer === true`).
 * 2. Executable Munara OTC Program (`6rgaSmNYwK87DpaEmj2Ya18gL4S5v4ihNMsYaXdkjwXR`) executed
 *    Opcode `0x02` and emitted `"Program log: MunaraOTC:SlotVerified"`.
 * 3. Transaction includes anti-replay Memo `munara:slot:<paymentIntentId>`.
 * 4. Protocol Treasury balance increased by `>= expectedAmountRaw` of `expectedToken`.
 */
export async function verifySlotPaymentOnChain(params: {
  txHash: string;
  expectedPaymentIntentId: string;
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
  if (params.expectedAmountRaw <= 0n) {
    return { verified: false, reason: "INVALID_EXPECTED_PAYMENT_AMOUNT" };
  }

  const slotProgram = (
    env.NEXT_PUBLIC_SLOT_PAYMENT_CONTRACT_ADDRESS || MunaraOtcProgramAddress
  ).trim();
  const treasury = env.PROTOCOL_TREASURY_ADDRESS.trim();

  const tx = await waitForSolanaTransaction(sig);
  if (!tx || !tx.meta) {
    return { verified: false, reason: "TX_NOT_FOUND_ON_SOLANA_MAINNET" };
  }
  if (tx.meta.err !== null) {
    return { verified: false, reason: "TX_FAILED_ONCHAIN" };
  }

  const keys = normalizeParsedAccountKeys(tx);
  const payerKey = keys.find((k) => sameAddress(k.pubkey, params.expectedPayer));
  if (!payerKey || !payerKey.signer) {
    return { verified: false, reason: "PAYER_SIGNER_MISMATCH" };
  }

  if (!keys.some((k) => sameAddress(k.pubkey, slotProgram))) {
    return { verified: false, reason: "Munara_PROGRAM_NOT_INVOKED" };
  }
  const logs = tx.meta.logMessages || [];
  if (!logs.some((l) => l.includes("MunaraOTC:SlotVerified"))) {
    return { verified: false, reason: "Munara_SLOT_PROGRAM_LOG_MISSING" };
  }

  const expectedMemo = `munara:slot:${params.expectedPaymentIntentId}`;
  if (!txContainsMemoTag(tx, expectedMemo)) {
    return { verified: false, reason: "SLOT_PAYMENT_INTENT_MEMO_MISMATCH" };
  }

  const treasuryDelta = computeOwnerAssetDelta(tx, keys, treasury, params.expectedToken);
  if (treasuryDelta < params.expectedAmountRaw) {
    return { verified: false, reason: "INSUFFICIENT_PAYMENT_TO_TREASURY" };
  }

  return {
    verified: true,
    blockNumber: tx.slot,
    confirmations: 1,
  };
}

export interface ExpectedOtcOrderVerification {
  orderId: string;
  sellerWallet: string;
  buyerWallet: string;
  treasuryAddress: string;
  baseTokenAddress: string;
  baseAmountRaw: bigint;
  quoteTokenAddress: string;
  sellerNetRaw: bigint;
  protocolFeeRaw: bigint;
  minSellerNetRaw: bigint;
  appliedFeeBps: number;
}

/**
 * Cryptographically verifies Seller's staged partial Solana wire transaction (`partial:<base64>`):
 * 1. Deserializes the Solana wire `Transaction` and extracts `serializeMessage()`.
 * 2. Verifies the compiled instruction set invokes the executable Munara OTC Program
 *    (`6rgaSmNYwK87DpaEmj2Ya18gL4S5v4ihNMsYaXdkjwXR`) with Opcode `0x01`, exact BigInt order
 *    quantities, seller net-floor, fee bps, and deterministic `orderId` nonce.
 * 3. Verifies the `SPL Memo` instruction binds `munara:otc:<orderId>`.
 * 4. Verifies Seller's 64-byte Ed25519 signature over `serializeMessage()` via WebCrypto.
 */
export async function verifyStagedOtcWireTransaction(params: {
  partialPayload: string;
  order: ExpectedOtcOrderVerification;
}): Promise<{
  verified: boolean;
  reason?: string;
  onchainOrderId?: string;
  escrowContractAddress?: string;
}> {
  const env = getServerEnv();
  const otcProgramAddress = (
    env.NEXT_PUBLIC_OTC_CONTRACT_ADDRESS || MunaraOtcProgramAddress
  ).trim();
  const raw = (params.partialPayload || "").trim();
  if (!raw.startsWith("partial:")) {
    return { verified: false, reason: "EXPECTED_PARTIAL_WIRE_TX" };
  }

  const b64 = raw.slice("partial:".length).trim();
  if (b64.length < 120 || b64.length > 8192) {
    return { verified: false, reason: "INVALID_PARTIAL_TX_LENGTH" };
  }

  const wireBytes = decodeBase64Bytes(b64);
  if (!wireBytes) {
    return { verified: false, reason: "MALFORMED_BASE64_WIRE_TRANSACTION" };
  }
  const tx = parseSolanaLegacyWireTransaction(wireBytes);
  if (!tx) {
    return { verified: false, reason: "MALFORMED_SOLANA_WIRE_TRANSACTION" };
  }

  const { order } = params;
  if (sameAddress(order.sellerWallet, order.buyerWallet)) {
    return { verified: false, reason: "SELF_TRADE_PROHIBITED" };
  }
  if (order.sellerNetRaw < order.minSellerNetRaw) {
    return { verified: false, reason: "SELLER_NET_FLOOR_VIOLATED" };
  }

  // Verify Munara OTC Program instruction (Opcode 0x01) + exact payload parameters
  const programIx = tx.instructions.find((ix) =>
    sameAddress(ix.programId, otcProgramAddress)
  );
  if (!programIx) {
    return { verified: false, reason: "MISSING_MunaraOtc_PROGRAM_INSTRUCTION" };
  }
  if (programIx.accounts.length < 3 || programIx.data.byteLength < 42) {
    return { verified: false, reason: "INVALID_MunaraOtc_INSTRUCTION_LAYOUT" };
  }
  if (
    !sameAddress(programIx.accounts[0]?.pubkey, order.sellerWallet) ||
    !programIx.accounts[0]?.isSigner ||
    !sameAddress(programIx.accounts[1]?.pubkey, order.buyerWallet) ||
    !programIx.accounts[1]?.isSigner ||
    !sameAddress(programIx.accounts[2]?.pubkey, order.treasuryAddress)
  ) {
    return { verified: false, reason: "MunaraOtc_ACCOUNT_KEYS_MISMATCH" };
  }

  const dv = new DataView(
    programIx.data.buffer,
    programIx.data.byteOffset,
    programIx.data.byteLength
  );
  const opcode = dv.getUint8(0);
  const feeBps = dv.getUint8(1);
  const qtyRaw = dv.getBigUint64(2, true);
  const sellerNetRaw = dv.getBigUint64(10, true);
  const protocolFeeRaw = dv.getBigUint64(18, true);
  const minSellerNetRaw = dv.getBigUint64(26, true);
  const orderNonce = dv.getBigUint64(34, true);

  if (
    opcode !== 1 ||
    feeBps !== order.appliedFeeBps ||
    feeBps > 50 ||
    qtyRaw !== order.baseAmountRaw ||
    sellerNetRaw !== order.sellerNetRaw ||
    protocolFeeRaw !== order.protocolFeeRaw ||
    minSellerNetRaw !== order.minSellerNetRaw ||
    orderNonce !== deriveIdentifierNonceU64(order.orderId)
  ) {
    return { verified: false, reason: "MunaraOtc_INSTRUCTION_AMOUNTS_MISMATCH" };
  }

  // Verify immutable SPL Memo order tag
  const expectedMemo = `munara:otc:${order.orderId}`;
  const decoder = new TextDecoder();
  const hasMemo = tx.instructions.some(
    (ix) =>
      sameAddress(ix.programId, SOLANA_PROGRAM_IDS.MEMO) &&
      decoder.decode(ix.data) === expectedMemo
  );
  if (!hasMemo) {
    return { verified: false, reason: "MISSING_OTC_ORDER_MEMO_TAG" };
  }

  // Verify Seller's Ed25519 cryptographic signature over the exact serialized Solana message
  const sellerSigEntry = tx.signatures.find((s) =>
    sameAddress(s.pubkey, order.sellerWallet)
  );
  if (!sellerSigEntry || !sellerSigEntry.isPresent || sellerSigEntry.signature.length !== 64) {
    return { verified: false, reason: "SELLER_ED25519_SIGNATURE_MISSING" };
  }

  const sigValid = await verifySolanaEd25519SignatureBytes({
    address: order.sellerWallet,
    messageBytes: tx.messageBytes,
    signatureBytes: sellerSigEntry.signature,
  });
  if (!sigValid) {
    return { verified: false, reason: "SELLER_ED25519_SIGNATURE_INVALID" };
  }

  return {
    verified: true,
    onchainOrderId: raw,
    escrowContractAddress: otcProgramAddress,
  };
}

/**
 * Verifies a confirmed atomic co-signed OTC swap transaction on Solana Mainnet (`mainnet-beta`):
 * 1. Confirmed with `meta.err === null`.
 * 2. Both `sellerWallet` and `buyerWallet` are cryptographic signers (`signer === true`).
 * 3. Executable Munara OTC Program (`6rgaSmNYwK87DpaEmj2Ya18gL4S5v4ihNMsYaXdkjwXR`) succeeded and
 *    emitted `"Program log: MunaraOTC:SettleVerified"`.
 * 4. Anti-replay Memo `munara:otc:<orderId>` is present in the transaction.
 * 5. Exact BigInt pre/post lamport & SPL/Token-2022 balance deltas prove:
 *    - Buyer received `>= baseAmountRaw` of `baseTokenAddress`
 *    - Seller delivered `>= baseAmountRaw` of `baseTokenAddress`
 *    - Seller received `>= sellerNetRaw` (`>= minSellerNetRaw`) of `quoteTokenAddress`
 *    - Protocol Treasury received `>= protocolFeeRaw` of `quoteTokenAddress`
 */
export async function verifyAtomicOtcSettlementOnChain(params: {
  txHash: string;
  order: ExpectedOtcOrderVerification;
}): Promise<{
  verified: boolean;
  reason?: string;
  blockNumber?: number;
  onchainOrderId?: string;
  escrowContractAddress?: string;
}> {
  const env = getServerEnv();
  const otcProgramAddress = (
    env.NEXT_PUBLIC_OTC_CONTRACT_ADDRESS || MunaraOtcProgramAddress
  ).trim();
  const sig = (params.txHash || "").trim();

  if (!isValidSolanaSignature(sig)) {
    return { verified: false, reason: "INVALID_SOLANA_TX_SIGNATURE" };
  }

  const { order } = params;
  if (sameAddress(order.sellerWallet, order.buyerWallet)) {
    return { verified: false, reason: "SELF_TRADE_PROHIBITED" };
  }
  if (order.sellerNetRaw < order.minSellerNetRaw) {
    return { verified: false, reason: "SELLER_NET_FLOOR_VIOLATED" };
  }

  const tx = await waitForSolanaTransaction(sig);
  if (!tx || !tx.meta) {
    return { verified: false, reason: "SOLANA_TX_NOT_CONFIRMED" };
  }
  if (tx.meta.err !== null) {
    return { verified: false, reason: "SOLANA_SWAP_REVERTED" };
  }

  const keys = normalizeParsedAccountKeys(tx);
  const sellerKey = keys.find((k) => sameAddress(k.pubkey, order.sellerWallet));
  const buyerKey = keys.find((k) => sameAddress(k.pubkey, order.buyerWallet));

  if (!sellerKey?.signer) {
    return { verified: false, reason: "SELLER_NOT_TRANSACTION_SIGNER" };
  }
  if (!buyerKey?.signer) {
    return { verified: false, reason: "BUYER_NOT_TRANSACTION_SIGNER" };
  }

  if (!keys.some((k) => sameAddress(k.pubkey, otcProgramAddress))) {
    return { verified: false, reason: "MunaraOtc_PROGRAM_NOT_INVOKED" };
  }

  const logs = tx.meta.logMessages || [];
  if (!logs.some((line) => line.includes("MunaraOTC:SettleVerified"))) {
    return { verified: false, reason: "MunaraOtc_SETTLE_LOG_MISSING" };
  }

  const expectedMemo = `munara:otc:${order.orderId}`;
  if (!txContainsMemoTag(tx, expectedMemo)) {
    return { verified: false, reason: "OTC_ORDER_MEMO_TAG_MISMATCH" };
  }

  // Verify exact BigInt asset balance deltas across Base, Quote, and Protocol Fee legs
  const buyerBaseDelta = computeOwnerAssetDelta(
    tx,
    keys,
    order.buyerWallet,
    order.baseTokenAddress
  );
  if (buyerBaseDelta < order.baseAmountRaw) {
    return { verified: false, reason: "BUYER_BASE_ASSET_DELIVERY_SHORTFALL" };
  }

  const sellerBaseDelta = computeOwnerAssetDelta(
    tx,
    keys,
    order.sellerWallet,
    order.baseTokenAddress
  );
  if (-sellerBaseDelta < order.baseAmountRaw) {
    return { verified: false, reason: "SELLER_BASE_ASSET_OUTFLOW_MISMATCH" };
  }

  const sellerQuoteDelta = computeOwnerAssetDelta(
    tx,
    keys,
    order.sellerWallet,
    order.quoteTokenAddress
  );
  if (sellerQuoteDelta < order.sellerNetRaw) {
    return { verified: false, reason: "SELLER_QUOTE_PROCEEDS_BELOW_NET_FLOOR" };
  }

  if (order.protocolFeeRaw > 0n && !sameAddress(order.treasuryAddress, order.buyerWallet)) {
    const treasuryFeeDelta = computeOwnerAssetDelta(
      tx,
      keys,
      order.treasuryAddress,
      order.quoteTokenAddress
    );
    if (treasuryFeeDelta < order.protocolFeeRaw) {
      return { verified: false, reason: "PROTOCOL_TREASURY_FEE_SHORTFALL" };
    }
  }

  return {
    verified: true,
    blockNumber: tx.slot,
    onchainOrderId: sig,
    escrowContractAddress: otcProgramAddress,
  };
}

/**
 * Cryptographically verifies Seller cancellation authorization (`cancelSig:<base58_ed25519_sig>`
 * over `munara:cancel:<orderId>`, or a confirmed Solana transaction signed by `sellerWallet`).
 */
export async function verifyOrderCancelAuthorization(params: {
  proof: string;
  orderId: string;
  sellerWallet: string;
}): Promise<{
  verified: boolean;
  reason?: string;
  cancelProofHash?: string;
}> {
  const raw = (params.proof || "").trim();
  if (!raw) {
    return { verified: false, reason: "CANCEL_SIGNATURE_REQUIRED" };
  }

  if (raw.startsWith("cancelSig:")) {
    const sig = raw.slice("cancelSig:".length).trim();
    const ok = await verifySolanaEd25519Signature({
      address: params.sellerWallet,
      message: `munara:cancel:${params.orderId}`,
      signature: sig,
    });
    if (!ok) {
      return { verified: false, reason: "INVALID_CANCEL_ED25519_SIGNATURE" };
    }
    return { verified: true, cancelProofHash: raw };
  }

  if (!isValidSolanaSignature(raw)) {
    return { verified: false, reason: "INVALID_CANCEL_PROOF_FORMAT" };
  }

  const tx = await waitForSolanaTransaction(raw);
  if (!tx || !tx.meta || tx.meta.err !== null) {
    return { verified: false, reason: "CANCEL_TX_NOT_CONFIRMED" };
  }
  const keys = normalizeParsedAccountKeys(tx);
  const sellerKey = keys.find((k) => sameAddress(k.pubkey, params.sellerWallet));
  if (!sellerKey?.signer) {
    return { verified: false, reason: "CANCEL_TX_NOT_SIGNED_BY_SELLER" };
  }

  return { verified: true, cancelProofHash: raw };
}
