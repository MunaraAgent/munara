import { INTP_CONTRACT_ADDRESS } from "@/config/brand";
import { SOLANA_MAINNET_DEFAULTS } from "@/config/env";
import {
  DEFAULT_BASE_FEE_BPS,
  DEFAULT_HOLDER_FEE_BPS,
  HARD_MAX_FEE_BPS,
  calculateSettlementBreakdown,
  formatTokenUnitsExact,
  parseTokenUnits,
} from "@/lib/math";
import { buildRfqShareUrl } from "@/lib/rfqLinks";
import { isValidSolanaAddress } from "@/lib/solana";
import {
  computeAmmSlippageComparison,
  computeSuggestedLimitQuote,
  type LiveSpotSnapshot,
} from "@/lib/spotPricing";
import {
  SOLANA_TOKEN_ADDRESSES,
  SOLANA_TOKEN_PRESETS,
  isNativeSolAddress,
} from "@/lib/tokens";
import type { AgentSide } from "@/lib/types";

export const HOLDER_THRESHOLD_UNITS = 10_000;
export const HOLDER_THRESHOLD_RAW = 10_000n * 10n ** 6n;
export const MIN_GOVERNANCE_UNITS = 1_000;
export const MIN_GOVERNANCE_RAW = 1_000n * 10n ** 6n;
export const BASE_AGENT_SLOT_LIMIT = 3;
export const HOLDER_AGENT_SLOT_LIMIT = 10;

async function solanaRpcPost<T = unknown>(
  rpcUrl: string,
  method: string,
  params: unknown[]
): Promise<T | null> {
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(5_500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: T };
    return json?.result ?? null;
  } catch {
    return null;
  }
}

async function readSplMintBalanceRaw(
  rpcUrl: string,
  walletAddress: string,
  mintAddress: string
): Promise<{ raw: bigint; decimals: number }> {
  const res = await solanaRpcPost<{
    value?: Array<{
      account?: {
        data?: {
          parsed?: {
            info?: {
              tokenAmount?: { amount?: string; decimals?: number };
            };
          };
        };
      };
    }>;
  }>(rpcUrl, "getTokenAccountsByOwner", [
    walletAddress,
    { mint: mintAddress },
    { encoding: "jsonParsed", commitment: "confirmed" },
  ]);

  let totalRaw = 0n;
  let decimals = 6;
  for (const item of res?.value || []) {
    const ta = item?.account?.data?.parsed?.info?.tokenAmount;
    if (!ta) continue;
    if (typeof ta.decimals === "number") decimals = ta.decimals;
    if (typeof ta.amount === "string" && /^\d+$/.test(ta.amount)) {
      totalRaw += BigInt(ta.amount);
    }
  }
  return { raw: totalRaw, decimals };
}

export interface WalletStandingResult {
  walletAddress: string;
  chainId: 101;
  network: "Solana Mainnet";
  slot: number | null;
  tierMode: "token" | "standard";
  tierMintAddress: string | null;
  tier: "standard" | "holder";
  feeBps: number;
  maxFeeBps: number;
  holderThresholdUnits: number;
  minGovernanceUnits: number;
  agentSlotLimit: number;
  governanceEligible: boolean;
  balances: {
    solLamports: string;
    solHuman: string;
    usdcMint: string;
    usdcRaw: string;
    usdcHuman: string;
    tierRaw: string;
    tierHuman: string;
  };
  checkedAt: string;
}

export async function inspectWalletStandingOnchain(
  walletAddress: string,
  options?: { rpcUrl?: string; tierContractAddress?: string }
): Promise<WalletStandingResult> {
  const cleanWallet = walletAddress.trim();
  if (!isValidSolanaAddress(cleanWallet)) {
    throw new Error("INVALID_WALLET_ADDRESS");
  }

  const rpcUrl = options?.rpcUrl || SOLANA_MAINNET_DEFAULTS.rpcUrl;
  const rawTierCa = (options?.tierContractAddress ?? INTP_CONTRACT_ADDRESS ?? "").trim();
  const hasTierCa = isValidSolanaAddress(rawTierCa);

  const [slotRes, solBalRes, usdcBal, tierBal] = await Promise.all([
    solanaRpcPost<number>(rpcUrl, "getSlot", [{ commitment: "confirmed" }]),
    solanaRpcPost<{ value?: number }>(rpcUrl, "getBalance", [
      cleanWallet,
      { commitment: "confirmed" },
    ]),
    readSplMintBalanceRaw(rpcUrl, cleanWallet, SOLANA_TOKEN_ADDRESSES.USDC),
    hasTierCa
      ? readSplMintBalanceRaw(rpcUrl, cleanWallet, rawTierCa)
      : Promise.resolve({ raw: 0n, decimals: 6 }),
  ]);

  const slot = typeof slotRes === "number" && Number.isFinite(slotRes) ? slotRes : null;
  const solLamports =
    typeof solBalRes?.value === "number" && solBalRes.value >= 0
      ? BigInt(Math.floor(solBalRes.value))
      : 0n;
  const usdcRaw = usdcBal.raw;
  const tierRaw = tierBal.raw;
  const tierDecimals = tierBal.decimals || 6;

  const holderThresholdRaw = BigInt(HOLDER_THRESHOLD_UNITS) * 10n ** BigInt(tierDecimals);
  const govThresholdRaw = BigInt(MIN_GOVERNANCE_UNITS) * 10n ** BigInt(tierDecimals);

  const isHolder = hasTierCa && tierRaw >= holderThresholdRaw;
  const governanceEligible = hasTierCa
    ? tierRaw >= govThresholdRaw
    : solLamports >= 100_000_000n;

  return {
    walletAddress: cleanWallet,
    chainId: 101,
    network: "Solana Mainnet",
    slot,
    tierMode: hasTierCa ? "token" : "standard",
    tierMintAddress: hasTierCa ? rawTierCa : null,
    tier: isHolder ? "holder" : "standard",
    feeBps: isHolder ? DEFAULT_HOLDER_FEE_BPS : DEFAULT_BASE_FEE_BPS,
    maxFeeBps: HARD_MAX_FEE_BPS,
    holderThresholdUnits: HOLDER_THRESHOLD_UNITS,
    minGovernanceUnits: MIN_GOVERNANCE_UNITS,
    agentSlotLimit: isHolder ? HOLDER_AGENT_SLOT_LIMIT : BASE_AGENT_SLOT_LIMIT,
    governanceEligible,
    balances: {
      solLamports: solLamports.toString(),
      solHuman: formatTokenUnitsExact(solLamports, 9),
      usdcMint: SOLANA_TOKEN_ADDRESSES.USDC,
      usdcRaw: usdcRaw.toString(),
      usdcHuman: formatTokenUnitsExact(usdcRaw, 6),
      tierRaw: tierRaw.toString(),
      tierHuman: formatTokenUnitsExact(tierRaw, tierDecimals),
    },
    checkedAt: new Date().toISOString(),
  };
}

export interface SimulateOtcQuoteParams {
  side?: string;
  baseSymbol?: string;
  quoteSymbol?: string;
  quantity?: string;
  holderTier?: boolean;
  spotSnapshot: LiveSpotSnapshot;
}

export function simulateDeterministicOtcQuote(params: SimulateOtcQuoteParams) {
  const side: AgentSide =
    String(params.side || "SELL").trim().toUpperCase() === "BUY" ? "BUY" : "SELL";
  const baseSymClean = String(params.baseSymbol || "SOL")
    .trim()
    .toUpperCase()
    .replace(/^\$/, "");
  const quoteSymClean = String(params.quoteSymbol || "USDC")
    .trim()
    .toUpperCase()
    .replace(/^\$/, "");
  const quantityHuman = String(params.quantity || "25")
    .replace(/,/g, "")
    .trim();

  if (baseSymClean === quoteSymClean) {
    throw new Error("BASE_AND_QUOTE_TOKENS_MUST_DIFFER");
  }

  const basePreset = SOLANA_TOKEN_PRESETS.find(
    (t) => t.symbol.toUpperCase() === baseSymClean
  );
  const quotePreset = SOLANA_TOKEN_PRESETS.find(
    (t) => t.symbol.toUpperCase() === quoteSymClean
  );

  if (!basePreset) {
    throw new Error(`UNSUPPORTED_BASE_SYMBOL:${baseSymClean}`);
  }
  if (!quotePreset) {
    throw new Error(`UNSUPPORTED_QUOTE_SYMBOL:${quoteSymClean}`);
  }

  const quantityRaw = parseTokenUnits(quantityHuman, basePreset.decimals);
  if (quantityRaw <= 0n) {
    throw new Error("QUANTITY_MUST_BE_POSITIVE");
  }

  const feeBps = params.holderTier ? DEFAULT_HOLDER_FEE_BPS : DEFAULT_BASE_FEE_BPS;
  const snap = params.spotSnapshot;

  const basePriceUsd = isNativeSolAddress(basePreset.address)
    ? snap.pricesUsd.SOL
    : snap.pricesByAddress?.[basePreset.address] ?? snap.pricesUsd[basePreset.symbol];
  const quotePriceUsd = isNativeSolAddress(quotePreset.address)
    ? snap.pricesUsd.SOL
    : snap.pricesByAddress?.[quotePreset.address] ?? snap.pricesUsd[quotePreset.symbol];

  if (!basePriceUsd || !quotePriceUsd || basePriceUsd <= 0 || quotePriceUsd <= 0) {
    throw new Error("SPOT_PRICE_UNAVAILABLE");
  }

  const suggested = computeSuggestedLimitQuote({
    side,
    quantityHuman,
    baseSymbol: basePreset.symbol,
    quoteSymbol: quotePreset.symbol,
    quoteDecimals: quotePreset.decimals,
    baseAddress: basePreset.address,
    quoteAddress: quotePreset.address,
    pricesUsd: snap.pricesUsd,
    pricesByAddress: snap.pricesByAddress,
  });

  const amm = computeAmmSlippageComparison({
    side,
    quantityHuman,
    baseSymbol: basePreset.symbol,
    quoteSymbol: quotePreset.symbol,
    quoteDecimals: quotePreset.decimals,
    feeBps,
    baseAddress: basePreset.address,
    quoteAddress: quotePreset.address,
    pricesUsd: snap.pricesUsd,
    pricesByAddress: snap.pricesByAddress,
    poolLiquidityUsd: snap.poolLiquidityUsd,
    poolLiquidityByAddress: snap.poolLiquidityByAddress,
  });

  if (!suggested || !amm) {
    throw new Error("QUOTE_SIMULATION_FAILED");
  }

  const spotQuoteRaw = parseTokenUnits(
    suggested.spotTotalQuote.toFixed(Math.min(8, quotePreset.decimals)),
    quotePreset.decimals
  );
  const safeGrossRaw = spotQuoteRaw > 0n ? spotQuoteRaw : 1n;
  const breakdown = calculateSettlementBreakdown(safeGrossRaw, feeBps);

  const rfqUrl = buildRfqShareUrl(
    {
      side,
      baseTokenAddress: basePreset.address,
      baseTokenSymbol: basePreset.symbol,
      baseTokenDecimals: basePreset.decimals,
      quoteTokenAddress: quotePreset.address,
      quoteTokenSymbol: quotePreset.symbol,
      quoteTokenDecimals: quotePreset.decimals,
      quantityHuman,
    },
    "https://munara.fun"
  );

  return {
    chainId: 101,
    network: "Solana Mainnet",
    side,
    baseToken: {
      symbol: basePreset.symbol,
      address: basePreset.address,
      decimals: basePreset.decimals,
      priceUsd: basePriceUsd,
    },
    quoteToken: {
      symbol: quotePreset.symbol,
      address: quotePreset.address,
      decimals: quotePreset.decimals,
      priceUsd: quotePriceUsd,
    },
    quantityHuman,
    quantityRaw: quantityRaw.toString(),
    spotQuoteHuman: suggested.spotTotalHuman,
    spotQuoteRaw: safeGrossRaw.toString(),
    suggestedLimitHuman: suggested.limitQuoteHuman,
    feeBps,
    protocolFeeRaw: breakdown.protocolFee.toString(),
    protocolFeeHuman: formatTokenUnitsExact(breakdown.protocolFee, quotePreset.decimals),
    sellerNetRaw: breakdown.sellerNet.toString(),
    sellerNetHuman: formatTokenUnitsExact(breakdown.sellerNet, quotePreset.decimals),
    ammComparison: {
      poolLiquidityUsd: amm.poolLiquidityUsd,
      ammPriceImpactPct: Number(amm.ammPriceImpactPct.toFixed(4)),
      ammTotalLossPct: Number(amm.ammTotalLossPct.toFixed(4)),
      ammEffectiveQuoteHuman: amm.ammEffectiveQuoteHuman,
      otcEffectiveQuoteHuman: amm.munaraEffectiveQuoteHuman,
      netSavedUsd: Number(amm.netSavedUsd.toFixed(2)),
      exceedsPoolDepth: amm.exceedsPoolDepth,
    },
    rfqUrl,
  };
}
