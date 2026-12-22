import { BRAND, INTP_CONTRACT_ADDRESS } from "@/config/brand";
import { SOLANA_MAINNET_DEFAULTS } from "@/config/env";
import { isValidSolanaAddress } from "@/lib/solana";
import { DEFAULT_TOKEN_SPOT_USD, type LiveSpotSnapshot } from "@/lib/spotPricing";

export const SOLANA_RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL || SOLANA_MAINNET_DEFAULTS.rpcUrl;
export const SOLANA_EXPLORER_URL = "https://solscan.io";

export const INTP_INITIAL_SUPPLY = 1_000_000_000;
export const INTP_TEAM_ALLOCATION = 0;
const DEFAULT_TIER_UNIT_USD = 0.00024;

export interface IntpOnchainTelemetry {
  tokenAddress: string;
  blockNumber: number | null;
  totalSupplyIntp: number;
  burnedDeadIntp: number;
  burnedZeroIntp: number;
  totalBurnedIntp: number;
  burnedSupplyPct: number;
  circulatingSupplyIntp: number;
  circulatingSupplyPct: number;
  rewardVaultIntp: number;
  rewardVaultSupplyPct: number;
  freeFloatIntp: number;
  freeFloatSupplyPct: number;
  teamAllocationIntp: number;
  teamAllocationPct: number;
  poolWethReserve: number;
  poolIntpReserve: number;
  poolSupplyPct: number;
  ethSpotUsd: number;
  intpSpotUsd: number;
  poolLiquidityUsd: number;
  volume24hUsd: number;
  circulatingMarketCapUsd: number;
  fdvUsd: number;
  burnedValueUsd: number;
  rewardVaultValueUsd: number;
  graduationPct: number;
  source: "solana-rpc" | "baseline";
  updatedAt: string;
}

export interface HolderTierRoiInput {
  tradeVolumeUsd: number;
  intpSpotUsd: number;
  holderThresholdTokens?: number;
  baseFeeBps?: number;
  holderFeeBps?: number;
  baseSlotLimit?: number;
  holderSlotLimit?: number;
  extraSlotPriceUsd?: number;
  walletBalanceIntp?: number;
}

export interface HolderTierRoiSummary {
  tradeVolumeUsd: number;
  intpSpotUsd: number;
  holderThresholdTokens: number;
  tierUnlockCostUsd: number;
  baseFeeBps: number;
  holderFeeBps: number;
  feeDiscountBps: number;
  feeReductionPct: number;
  standardFeeUsd: number;
  holderFeeUsd: number;
  feeSavedUsd: number;
  annualizedFeeSavedUsd: number;
  extraSlotsUnlocked: number;
  slotCapacityValueUsd: number;
  combinedMonthlyBenefitUsd: number;
  breakEvenVolumeUsd: number;
  feeRoiMultiple: number;
  tokensShortfall: number;
  shortfallCostUsd: number;
  isAlreadyEligible: boolean;
}

export function buildIntpTelemetrySnapshot(params: {
  tokenAddress: string;
  blockNumber: number | null;
  totalSupplyIntp: number;
  burnedIntp?: number;
  poolLiquidityUsd?: number;
  solSpotUsd: number;
  spotPriceUsd: number;
  volume24hUsd: number;
  graduationPct?: number;
  source: "solana-rpc" | "baseline";
  updatedAt: string;
}): IntpOnchainTelemetry {
  const totalSupply = Math.max(1, params.totalSupplyIntp || INTP_INITIAL_SUPPLY);
  const burned = Math.max(0, params.burnedIntp || 0);
  const circulating = Math.max(0, totalSupply - burned);
  const spot = params.spotPriceUsd > 0 ? params.spotPriceUsd : DEFAULT_TIER_UNIT_USD;
  const poolLiq = Math.max(0, params.poolLiquidityUsd ?? 0);
  const solUsd = params.solSpotUsd > 0 ? params.solSpotUsd : DEFAULT_TOKEN_SPOT_USD.SOL;
  const poolSolReserve = poolLiq > 0 ? poolLiq / 2 / solUsd : 0;
  const poolTokenReserve = poolLiq > 0 && spot > 0 ? poolLiq / 2 / spot : 0;

  return {
    tokenAddress: params.tokenAddress,
    blockNumber: params.blockNumber,
    totalSupplyIntp: totalSupply,
    burnedDeadIntp: burned,
    burnedZeroIntp: 0,
    totalBurnedIntp: burned,
    burnedSupplyPct: (burned / totalSupply) * 100,
    circulatingSupplyIntp: circulating,
    circulatingSupplyPct: (circulating / totalSupply) * 100,
    rewardVaultIntp: 0,
    rewardVaultSupplyPct: 0,
    freeFloatIntp: circulating,
    freeFloatSupplyPct: (circulating / totalSupply) * 100,
    teamAllocationIntp: 0,
    teamAllocationPct: 0,
    poolWethReserve: poolSolReserve,
    poolIntpReserve: poolTokenReserve,
    poolSupplyPct: (poolTokenReserve / totalSupply) * 100,
    ethSpotUsd: solUsd,
    intpSpotUsd: spot,
    poolLiquidityUsd: poolLiq,
    volume24hUsd: Math.max(0, params.volume24hUsd),
    circulatingMarketCapUsd: circulating * spot,
    fdvUsd: totalSupply * spot,
    burnedValueUsd: burned * spot,
    rewardVaultValueUsd: 0,
    graduationPct: params.graduationPct ?? 0,
    source: params.source,
    updatedAt: params.updatedAt,
  };
}

export const BASELINE_INTP_TELEMETRY: IntpOnchainTelemetry = buildIntpTelemetrySnapshot({
  tokenAddress: INTP_CONTRACT_ADDRESS || "",
  blockNumber: null,
  totalSupplyIntp: INTP_INITIAL_SUPPLY,
  burnedIntp: 0,
  poolLiquidityUsd: 45_000,
  solSpotUsd: DEFAULT_TOKEN_SPOT_USD.SOL,
  spotPriceUsd: DEFAULT_TIER_UNIT_USD,
  volume24hUsd: 0,
  graduationPct: 0,
  source: "baseline",
  updatedAt: new Date().toISOString(),
});

export function computeHolderTierRoi(input: HolderTierRoiInput): HolderTierRoiSummary {
  const tradeVolumeUsd =
    Number.isFinite(input.tradeVolumeUsd) && input.tradeVolumeUsd >= 0 ? input.tradeVolumeUsd : 0;
  const intpSpotUsd =
    Number.isFinite(input.intpSpotUsd) && input.intpSpotUsd > 0
      ? input.intpSpotUsd
      : DEFAULT_TIER_UNIT_USD;

  const holderThresholdTokens =
    Number.isFinite(input.holderThresholdTokens) && (input.holderThresholdTokens ?? 0) > 0
      ? Number(input.holderThresholdTokens)
      : 10_000;
  const baseFeeBps =
    Number.isFinite(input.baseFeeBps) && (input.baseFeeBps ?? 0) >= 0
      ? Number(input.baseFeeBps)
      : 20;
  const holderFeeBps =
    Number.isFinite(input.holderFeeBps) && (input.holderFeeBps ?? 0) >= 0
      ? Number(input.holderFeeBps)
      : 10;
  const baseSlotLimit =
    Number.isFinite(input.baseSlotLimit) && (input.baseSlotLimit ?? 0) >= 0
      ? Number(input.baseSlotLimit)
      : 3;
  const holderSlotLimit =
    Number.isFinite(input.holderSlotLimit) && (input.holderSlotLimit ?? 0) >= 0
      ? Number(input.holderSlotLimit)
      : 10;
  const extraSlotPriceUsd =
    Number.isFinite(input.extraSlotPriceUsd) && (input.extraSlotPriceUsd ?? 0) >= 0
      ? Number(input.extraSlotPriceUsd)
      : 0.2;

  const tierUnlockCostUsd = holderThresholdTokens * intpSpotUsd;
  const feeDiscountBps = Math.max(0, baseFeeBps - holderFeeBps);
  const feeReductionPct = baseFeeBps > 0 ? (feeDiscountBps / baseFeeBps) * 100 : 0;

  const standardFeeUsd = (tradeVolumeUsd * baseFeeBps) / 10_000;
  const holderFeeUsd = (tradeVolumeUsd * holderFeeBps) / 10_000;
  const feeSavedUsd = Math.max(0, standardFeeUsd - holderFeeUsd);
  const annualizedFeeSavedUsd = feeSavedUsd * 12;

  const extraSlotsUnlocked = Math.max(0, holderSlotLimit - baseSlotLimit);
  const slotCapacityValueUsd = extraSlotsUnlocked * extraSlotPriceUsd;
  const combinedMonthlyBenefitUsd = feeSavedUsd + slotCapacityValueUsd;

  const discountDecimal = feeDiscountBps / 10_000;
  const breakEvenVolumeUsd = discountDecimal > 0 ? tierUnlockCostUsd / discountDecimal : 0;
  const feeRoiMultiple = tierUnlockCostUsd > 0 ? feeSavedUsd / tierUnlockCostUsd : 0;

  const walletBalance = Math.max(0, input.walletBalanceIntp ?? 0);
  const isAlreadyEligible = walletBalance >= holderThresholdTokens;
  const tokensShortfall = isAlreadyEligible ? 0 : Math.max(0, holderThresholdTokens - walletBalance);
  const shortfallCostUsd = tokensShortfall * intpSpotUsd;

  return {
    tradeVolumeUsd,
    intpSpotUsd,
    holderThresholdTokens,
    tierUnlockCostUsd,
    baseFeeBps,
    holderFeeBps,
    feeDiscountBps,
    feeReductionPct,
    standardFeeUsd,
    holderFeeUsd,
    feeSavedUsd,
    annualizedFeeSavedUsd,
    extraSlotsUnlocked,
    slotCapacityValueUsd,
    combinedMonthlyBenefitUsd,
    breakEvenVolumeUsd,
    feeRoiMultiple,
    tokensShortfall,
    shortfallCostUsd,
    isAlreadyEligible,
  };
}

export async function fetchLiveIntpTokenomics(
  explicitCa?: string
): Promise<IntpOnchainTelemetry> {
  const candidateCa = (explicitCa || INTP_CONTRACT_ADDRESS || "").trim();
  const hasLiveMint = isValidSolanaAddress(candidateCa);

  const rpcBatch: Array<Record<string, unknown>> = [
    { jsonrpc: "2.0", id: 1, method: "getSlot", params: [] },
  ];
  if (hasLiveMint) {
    rpcBatch.push({
      jsonrpc: "2.0",
      id: 2,
      method: "getTokenSupply",
      params: [candidateCa],
    });
  }

  const [rpcSettled, spotSettled, dsSettled] = await Promise.allSettled([
    fetch(SOLANA_RPC_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(rpcBatch),
      signal: AbortSignal.timeout(6_000),
    }),
    fetch("/api/spot", {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(4_500),
    }),
    hasLiveMint
      ? fetch(`https://api.dexscreener.com/latest/dex/tokens/${candidateCa}`, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(5_000),
        })
      : Promise.resolve(null),
  ]);

  let solSpotUsd = DEFAULT_TOKEN_SPOT_USD.SOL;
  let spotMnraUsd = DEFAULT_TIER_UNIT_USD;
  let volume24hUsd = 0;
  let poolLiquidityUsd = 45_000;
  let slotNumber: number | null = null;
  let totalSupply = INTP_INITIAL_SUPPLY;
  let source: IntpOnchainTelemetry["source"] = "baseline";

  if (spotSettled.status === "fulfilled" && spotSettled.value.ok) {
    try {
      const spotJson = (await spotSettled.value.json()) as LiveSpotSnapshot;
      const sPrice = spotJson.solSpotUsd ?? spotJson.ethSpotUsd;
      if (Number.isFinite(sPrice) && sPrice > 5) {
        solSpotUsd = sPrice;
      }
      const pToken = spotJson.pricesUsd?.[BRAND.tokenCode];
      if (Number.isFinite(pToken) && (pToken ?? 0) > 0) {
        spotMnraUsd = Number(pToken);
      }
      const vToken = Number(spotJson.volumes24hUsd?.[BRAND.tokenCode] ?? 0);
      if (Number.isFinite(vToken) && vToken >= 0) {
        volume24hUsd = vToken;
      }
    } catch {
      // Optional
    }
  }

  if (dsSettled.status === "fulfilled" && dsSettled.value && dsSettled.value.ok) {
    try {
      const dsJson = (await dsSettled.value.json()) as {
        pairs?: Array<{
          chainId?: string;
          priceUsd?: string;
          volume?: { h24?: number };
          liquidity?: { usd?: number };
        }>;
      };
      for (const pair of dsJson?.pairs || []) {
        if (pair?.chainId !== "solana") continue;
        const p = Number(pair.priceUsd);
        if (Number.isFinite(p) && p > 0) spotMnraUsd = p;
        const v = Number(pair.volume?.h24 || 0);
        if (Number.isFinite(v) && v > volume24hUsd) volume24hUsd = v;
        const liq = Number(pair.liquidity?.usd || 0);
        if (Number.isFinite(liq) && liq >= 500) {
          poolLiquidityUsd = Math.max(poolLiquidityUsd, liq);
        }
      }
    } catch {
      // Optional
    }
  }

  if (rpcSettled.status === "fulfilled" && rpcSettled.value.ok) {
    try {
      const items = (await rpcSettled.value.json()) as Array<{
        id: number;
        result?: unknown;
      }>;
      if (Array.isArray(items)) {
        for (const entry of items) {
          if (entry.id === 1 && typeof entry.result === "number") {
            slotNumber = entry.result;
            source = "solana-rpc";
          }
          if (entry.id === 2 && entry.result && typeof entry.result === "object") {
            const val = (entry.result as { value?: { uiAmount?: number } }).value;
            if (typeof val?.uiAmount === "number" && val.uiAmount > 0) {
              totalSupply = val.uiAmount;
              source = "solana-rpc";
            }
          }
        }
      }
    } catch {
      // Optional
    }
  }

  const burned = Math.max(0, INTP_INITIAL_SUPPLY - totalSupply);

  return buildIntpTelemetrySnapshot({
    tokenAddress: hasLiveMint ? candidateCa : "",
    blockNumber: slotNumber,
    totalSupplyIntp: Math.max(totalSupply, INTP_INITIAL_SUPPLY),
    burnedIntp: burned,
    poolLiquidityUsd,
    solSpotUsd,
    spotPriceUsd: spotMnraUsd,
    volume24hUsd,
    source,
    updatedAt: new Date().toISOString(),
  });
}

export function formatIntpCompact(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "0";
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  return Math.round(val).toLocaleString("en-US");
}

export function formatIntpExactWhole(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "0";
  return Math.round(val).toLocaleString("en-US");
}

export function formatMicroUsdPrice(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "$0.00";
  if (val >= 1) return `$${val.toFixed(4)}`;
  if (val >= 0.01) return `$${val.toFixed(5)}`;
  if (val >= 0.0001) return `$${val.toFixed(6)}`;
  return `$${val.toFixed(8)}`;
}

