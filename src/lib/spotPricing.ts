import { SOLANA_TOKEN_ADDRESSES, isNativeSolAddress, isValidTokenAddress } from "@/lib/tokens";
import type { AgentSide } from "@/lib/types";

/**
 * Baseline USD reference prices on Solana Mainnet (`mainnet-beta`) used instantaneously
 * before live Jupiter / DexScreener telemetry resolves.
 */
export const DEFAULT_TOKEN_SPOT_USD: Readonly<Record<string, number>> = {
  SOL: 188,
  WSOL: 188,
  USDC: 1,
  USDT: 1,
  JUP: 0.84,
  RAY: 3.15,
  JTO: 2.65,
  PYTH: 0.28,
  BONK: 0.000021,
};

/**
 * Verified baseline on-chain pool TVL (USD) across Solana Mainnet DEX pools,
 * refreshed dynamically from live DexScreener Solana liquidity telemetry on `/api/spot`.
 */
export const DEFAULT_POOL_LIQUIDITY_USD: Readonly<Record<string, number>> = {
  SOL: 185_000_000,
  WSOL: 185_000_000,
  USDC: 250_000_000,
  USDT: 140_000_000,
  JUP: 18_500_000,
  RAY: 22_000_000,
  JTO: 9_800_000,
  PYTH: 8_400_000,
  BONK: 14_200_000,
};

/** Standard Raydium / PumpSwap AMM LP swap fee (25-30 bps) */
export const DEFAULT_AMM_SWAP_FEE_BPS = 30;

/** Default protective slippage buffer (150 bps = 1.50%) */
export const DEFAULT_MARKET_LIMIT_BUFFER_BPS = 150;

export interface LiveSpotSnapshot {
  pricesUsd: Record<string, number>;
  pricesByAddress?: Record<string, number>;
  volumes24hUsd?: Record<string, number>;
  poolLiquidityUsd?: Record<string, number>;
  poolLiquidityByAddress?: Record<string, number>;
  intpGraduationPct?: number;
  solSpotUsd?: number;
  ethSpotUsd: number;
  source: "solana-dex" | "jupiter" | "binance" | "fallback";
  updatedAt?: string;
}

export function getDefaultQuantityForAsset(symbol: string): string {
  switch (symbol.trim().toUpperCase()) {
    case "SOL":
    case "WSOL":
      return "5";
    case "MNRA":
    case "INTP":
      return "1000000";
    case "JUP":
    case "PYTH":
      return "1000";
    case "RAY":
    case "JTO":
      return "250";
    case "BONK":
      return "25000000";
    case "USDC":
    case "USDT":
      return "500";
    default:
      return "100";
  }
}

export function getQuickAmountsForAsset(symbol: string): readonly string[] {
  switch (symbol.trim().toUpperCase()) {
    case "SOL":
    case "WSOL":
      return ["1", "5", "25", "100"];
    case "MNRA":
    case "INTP":
      return ["500000", "2500000", "10000000", "25000000"];
    case "JUP":
    case "PYTH":
      return ["500", "2500", "10000", "50000"];
    case "RAY":
    case "JTO":
      return ["100", "500", "2500", "10000"];
    case "BONK":
      return ["10000000", "50000000", "250000000", "1000000000"];
    case "USDC":
    case "USDT":
      return ["100", "1000", "5000", "25000"];
    default:
      return ["10", "100", "1000", "10000"];
  }
}

export function formatSpotDisplayPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000) {
    return value.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (value >= 1) return value.toFixed(2).replace(/\.00$/, "");
  if (value >= 0.01) return value.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  if (value >= 0.0001) return value.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  return value.toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
}

export function formatSmartQuoteAmount(value: number, quoteDecimals = 6): string {
  if (!Number.isFinite(value) || value <= 0) return "0";

  const safeDecimals = Math.max(0, Math.min(18, Math.floor(quoteDecimals)));
  if (safeDecimals === 0) {
    return String(Math.max(1, Math.round(value)));
  }

  let displayDecimals: number;
  if (value >= 1_000) {
    displayDecimals = Math.min(2, safeDecimals);
  } else if (value >= 10) {
    displayDecimals = Math.min(2, safeDecimals);
  } else if (value >= 1) {
    displayDecimals = Math.min(4, safeDecimals);
  } else if (value >= 0.01) {
    displayDecimals = Math.min(6, safeDecimals);
  } else {
    displayDecimals = Math.min(8, safeDecimals);
  }

  const minUnit = Math.pow(10, -safeDecimals);
  const clamped = Math.max(minUnit, value);
  const fixed = clamped.toFixed(displayDecimals);

  if (Number(fixed) === 0) {
    return clamped.toFixed(safeDecimals).replace(/\.?0+$/, "") || minUnit.toFixed(safeDecimals);
  }

  if (fixed.includes(".")) {
    return fixed.replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, "");
  }
  return fixed;
}

export interface SuggestedLimitResult {
  limitQuoteHuman: string;
  spotTotalQuote: number;
  unitRateQuote: number;
  spotTotalHuman: string;
  unitRateHuman: string;
}

function resolveAssetUsdPrice(
  symbol: string,
  address: string | undefined,
  pricesUsd: Readonly<Record<string, number>>,
  pricesByAddress?: Readonly<Record<string, number>>
): number | undefined {
  if (address && pricesByAddress) {
    const cleanAddr = address.trim();
    if (isNativeSolAddress(cleanAddr) && pricesUsd.SOL) return pricesUsd.SOL;
    const byAddr = pricesByAddress[cleanAddr];
    if (byAddr && byAddr > 0) return byAddr;
  }
  const bySym = pricesUsd[symbol.trim().toUpperCase()];
  return bySym && bySym > 0 ? bySym : undefined;
}

export function computeSuggestedLimitQuote(params: {
  side: AgentSide;
  quantityHuman: string;
  baseSymbol: string;
  quoteSymbol: string;
  quoteDecimals: number;
  baseAddress?: string;
  quoteAddress?: string;
  pricesUsd?: Readonly<Record<string, number>>;
  pricesByAddress?: Readonly<Record<string, number>>;
  bufferBps?: number;
}): SuggestedLimitResult | null {
  const cleanQty = params.quantityHuman.replace(/,/g, "").trim();
  const qty = Number(cleanQty);
  if (!Number.isFinite(qty) || qty <= 0) return null;

  const prices = params.pricesUsd ?? DEFAULT_TOKEN_SPOT_USD;
  const baseUsd = resolveAssetUsdPrice(
    params.baseSymbol,
    params.baseAddress,
    prices,
    params.pricesByAddress
  );
  const quoteUsd = resolveAssetUsdPrice(
    params.quoteSymbol,
    params.quoteAddress,
    prices,
    params.pricesByAddress
  );
  if (!baseUsd || !quoteUsd || baseUsd <= 0 || quoteUsd <= 0) {
    return null;
  }

  const unitRateQuote = baseUsd / quoteUsd;
  const spotTotalQuote = qty * unitRateQuote;
  const buffer = Math.max(0, Math.min(2000, params.bufferBps ?? DEFAULT_MARKET_LIMIT_BUFFER_BPS));
  const multiplier =
    params.side === "SELL" ? 1 - buffer / 10_000 : 1 + buffer / 10_000;

  const suggestedVal = spotTotalQuote * multiplier;

  return {
    limitQuoteHuman: formatSmartQuoteAmount(suggestedVal, params.quoteDecimals),
    spotTotalQuote,
    unitRateQuote,
    spotTotalHuman: formatSmartQuoteAmount(spotTotalQuote, params.quoteDecimals),
    unitRateHuman:
      unitRateQuote < 0.01
        ? formatSpotDisplayPrice(unitRateQuote)
        : formatSmartQuoteAmount(unitRateQuote, Math.max(2, Math.min(6, params.quoteDecimals))),
  };
}

export interface OffMarketCheck {
  isUnfavorableToMatch: boolean;
  deviationPct: number;
  message: string;
  suggestedLimitHuman: string;
}

export function checkOffMarketLimit(params: {
  side: AgentSide;
  quantityHuman: string;
  limitQuoteHuman: string;
  baseSymbol: string;
  quoteSymbol: string;
  quoteDecimals: number;
  baseAddress?: string;
  quoteAddress?: string;
  pricesUsd?: Readonly<Record<string, number>>;
  pricesByAddress?: Readonly<Record<string, number>>;
}): OffMarketCheck | null {
  const suggested = computeSuggestedLimitQuote(params);
  if (!suggested || suggested.spotTotalQuote <= 0) return null;

  const entered = Number(params.limitQuoteHuman.replace(/,/g, "").trim());
  if (!Number.isFinite(entered) || entered <= 0) return null;

  const spot = suggested.spotTotalQuote;

  if (params.side === "SELL" && entered > spot * 1.12) {
    const pctAbove = Math.round(((entered - spot) / spot) * 100);
    return {
      isUnfavorableToMatch: true,
      deviationPct: pctAbove,
      suggestedLimitHuman: suggested.limitQuoteHuman,
      message: `Min price (${params.limitQuoteHuman} ${params.quoteSymbol}) is +${pctAbove > 999 ? "999+" : pctAbove}% above live Solana Mainnet spot (~${suggested.spotTotalHuman} ${params.quoteSymbol} for ${params.quantityHuman} ${params.baseSymbol}), so market counterparties will not match.`,
    };
  }

  if (params.side === "BUY" && entered < spot * 0.88) {
    const pctBelow = Math.round(((spot - entered) / spot) * 100);
    return {
      isUnfavorableToMatch: true,
      deviationPct: pctBelow,
      suggestedLimitHuman: suggested.limitQuoteHuman,
      message: `Max spend (${params.limitQuoteHuman} ${params.quoteSymbol}) is ${pctBelow}% below live Solana Mainnet spot (~${suggested.spotTotalHuman} ${params.quoteSymbol} for ${params.quantityHuman} ${params.baseSymbol}), so market sellers will not match.`,
    };
  }

  return null;
}

export interface AmmSlippageComparison {
  spotValueUsd: number;
  poolLiquidityUsd: number;
  ammPriceImpactPct: number;
  ammTotalLossPct: number;
  ammEffectiveQuoteHuman: string;
  munaraEffectiveQuoteHuman: string;
  netSavedQuote: number;
  netSavedQuoteHuman: string;
  netSavedUsd: number;
  exceedsPoolDepth: boolean;
}

function resolvePoolLiquidityUsd(
  symbol: string,
  address: string | undefined,
  poolLiquidityUsd?: Readonly<Record<string, number>>,
  poolLiquidityByAddress?: Readonly<Record<string, number>>
): number {
  if (address && poolLiquidityByAddress) {
    const clean = address.trim();
    if (isNativeSolAddress(clean) && poolLiquidityUsd?.SOL) return poolLiquidityUsd.SOL;
    const byAddr = poolLiquidityByAddress[clean];
    if (byAddr && byAddr >= 500) return byAddr;
  }
  const sym = symbol.trim().toUpperCase();
  const bySym = poolLiquidityUsd?.[sym] ?? DEFAULT_POOL_LIQUIDITY_USD[sym];
  return bySym && bySym >= 500 ? bySym : 45_000;
}

export function computeAmmSlippageComparison(params: {
  side: AgentSide;
  quantityHuman: string;
  baseSymbol: string;
  quoteSymbol: string;
  quoteDecimals: number;
  feeBps: number;
  baseAddress?: string;
  quoteAddress?: string;
  pricesUsd?: Readonly<Record<string, number>>;
  pricesByAddress?: Readonly<Record<string, number>>;
  poolLiquidityUsd?: Readonly<Record<string, number>>;
  poolLiquidityByAddress?: Readonly<Record<string, number>>;
}): AmmSlippageComparison | null {
  const cleanQty = params.quantityHuman.replace(/,/g, "").trim();
  const qty = Number(cleanQty);
  if (!Number.isFinite(qty) || qty <= 0) return null;

  const prices = params.pricesUsd ?? DEFAULT_TOKEN_SPOT_USD;
  const baseUsd = resolveAssetUsdPrice(
    params.baseSymbol,
    params.baseAddress,
    prices,
    params.pricesByAddress
  );
  const quoteUsd = resolveAssetUsdPrice(
    params.quoteSymbol,
    params.quoteAddress,
    prices,
    params.pricesByAddress
  );
  if (!baseUsd || !quoteUsd || baseUsd <= 0 || quoteUsd <= 0) return null;

  const spotValueUsd = qty * baseUsd;
  const spotValueQuote = spotValueUsd / quoteUsd;
  if (!Number.isFinite(spotValueUsd) || spotValueUsd <= 0) return null;

  const baseTvl = resolvePoolLiquidityUsd(
    params.baseSymbol,
    params.baseAddress,
    params.poolLiquidityUsd,
    params.poolLiquidityByAddress
  );
  const quoteTvl = resolvePoolLiquidityUsd(
    params.quoteSymbol,
    params.quoteAddress,
    params.poolLiquidityUsd,
    params.poolLiquidityByAddress
  );
  const bottleneckTvlUsd = Math.min(baseTvl, quoteTvl);
  const singleSideReserveUsd = Math.max(250, bottleneckTvlUsd / 2);

  const fAmm = DEFAULT_AMM_SWAP_FEE_BPS / 10_000;
  const fOtc = Math.max(0, Math.min(500, params.feeBps)) / 10_000;

  if (params.side === "SELL") {
    const vAfterFee = spotValueUsd * (1 - fAmm);
    const outUsdAmm = (singleSideReserveUsd * vAfterFee) / (singleSideReserveUsd + vAfterFee);
    const outUsdPureCurve =
      (singleSideReserveUsd * spotValueUsd) / (singleSideReserveUsd + spotValueUsd);

    const ammPriceImpactPct = Math.max(0, ((spotValueUsd - outUsdPureCurve) / spotValueUsd) * 100);
    const ammTotalLossPct = Math.max(0, ((spotValueUsd - outUsdAmm) / spotValueUsd) * 100);

    const ammOutQuote = outUsdAmm / quoteUsd;
    const otcNetQuote = spotValueQuote * (1 - fOtc);
    const netSavedQuote = Math.max(0, otcNetQuote - ammOutQuote);
    const netSavedUsd = netSavedQuote * quoteUsd;

    return {
      spotValueUsd,
      poolLiquidityUsd: bottleneckTvlUsd,
      ammPriceImpactPct,
      ammTotalLossPct,
      ammEffectiveQuoteHuman: formatSmartQuoteAmount(ammOutQuote, params.quoteDecimals),
      munaraEffectiveQuoteHuman: formatSmartQuoteAmount(otcNetQuote, params.quoteDecimals),
      netSavedQuote,
      netSavedQuoteHuman: formatSmartQuoteAmount(netSavedQuote, params.quoteDecimals),
      netSavedUsd,
      exceedsPoolDepth: spotValueUsd >= singleSideReserveUsd * 0.88,
    };
  }

  const exceedsPoolDepth = spotValueUsd >= singleSideReserveUsd * 0.88;
  const clampedTargetUsd = Math.min(spotValueUsd, singleSideReserveUsd * 0.94);

  const inUsdPureCurve =
    (singleSideReserveUsd * clampedTargetUsd) /
    Math.max(1, singleSideReserveUsd - clampedTargetUsd);
  const inUsdAmm = inUsdPureCurve / (1 - fAmm);

  const effectiveTargetRatio = spotValueUsd / Math.max(0.0001, clampedTargetUsd);
  const scaledInUsdAmm = inUsdAmm * effectiveTargetRatio;
  const scaledInUsdPure = inUsdPureCurve * effectiveTargetRatio;

  const ammPriceImpactPct = Math.max(0, ((scaledInUsdPure - spotValueUsd) / spotValueUsd) * 100);
  const ammTotalLossPct = Math.max(0, ((scaledInUsdAmm - spotValueUsd) / spotValueUsd) * 100);

  const ammSpendQuote = scaledInUsdAmm / quoteUsd;
  const otcGrossSpendQuote = spotValueQuote;
  const netSavedQuote = Math.max(0, ammSpendQuote - otcGrossSpendQuote);
  const netSavedUsd = netSavedQuote * quoteUsd;

  return {
    spotValueUsd,
    poolLiquidityUsd: bottleneckTvlUsd,
    ammPriceImpactPct,
    ammTotalLossPct,
    ammEffectiveQuoteHuman: formatSmartQuoteAmount(ammSpendQuote, params.quoteDecimals),
    munaraEffectiveQuoteHuman: formatSmartQuoteAmount(otcGrossSpendQuote, params.quoteDecimals),
    netSavedQuote,
    netSavedQuoteHuman: formatSmartQuoteAmount(netSavedQuote, params.quoteDecimals),
    netSavedUsd,
    exceedsPoolDepth,
  };
}

let cachedClientSpot: { expiresAt: number; data: LiveSpotSnapshot } | null = null;

export async function fetchLiveSpotPricesUsd(
  extraAddresses?: readonly string[]
): Promise<LiveSpotSnapshot> {
  const cleanExtras = (extraAddresses ?? [])
    .map((a) => a.trim())
    .filter((a) => isValidTokenAddress(a) && !isNativeSolAddress(a));

  if (cleanExtras.length === 0 && cachedClientSpot && cachedClientSpot.expiresAt > Date.now()) {
    return cachedClientSpot.data;
  }

  try {
    const qs = cleanExtras.length > 0 ? `?tokens=${encodeURIComponent(cleanExtras.join(","))}` : "";
    const res = await fetch(`/api/spot${qs}`, { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as LiveSpotSnapshot;
      if (json?.pricesUsd && typeof json.pricesUsd === "object") {
        if (cleanExtras.length === 0) {
          cachedClientSpot = { expiresAt: Date.now() + 15_000, data: json };
        }
        return json;
      }
    }
  } catch {
    // Fall back to direct DexScreener Solana lookup if /api/spot unreachable
  }

  try {
    const addrs = Array.from(
      new Set([
        SOLANA_TOKEN_ADDRESSES.SOL,
        SOLANA_TOKEN_ADDRESSES.JUP,
        SOLANA_TOKEN_ADDRESSES.RAY,
        ...cleanExtras,
      ])
    );
    const dsRes = await fetch(
      `https://api.dexscreener.com/latest/dex/tokens/${addrs.join(",")}`,
      { signal: AbortSignal.timeout(4_500) }
    );
    if (dsRes.ok) {
      const dsJson = (await dsRes.json()) as {
        pairs?: Array<{
          chainId?: string;
          baseToken?: { address?: string; symbol?: string };
          priceUsd?: string;
          liquidity?: { usd?: number };
        }>;
      };
      const pricesUsd: Record<string, number> = { ...DEFAULT_TOKEN_SPOT_USD };
      const pricesByAddress: Record<string, number> = {};
      const poolLiquidityUsd: Record<string, number> = { ...DEFAULT_POOL_LIQUIDITY_USD };
      const poolLiquidityByAddress: Record<string, number> = {};
      for (const pair of dsJson?.pairs || []) {
        if (pair?.chainId !== "solana") continue;
        const p = Number(pair.priceUsd);
        const addr = (pair.baseToken?.address || "").trim();
        const sym = (pair.baseToken?.symbol || "").trim().toUpperCase();
        if (!Number.isFinite(p) || p <= 0 || !addr) continue;
        pricesByAddress[addr] = p;
        if (sym) pricesUsd[sym] = p;
        const liq = Number(pair.liquidity?.usd || 0);
        if (liq >= 500) {
          poolLiquidityByAddress[addr] = Math.max(poolLiquidityByAddress[addr] || 0, liq);
          if (sym) poolLiquidityUsd[sym] = Math.max(poolLiquidityUsd[sym] || 0, liq);
        }
      }
      const solUsd = pricesUsd.SOL || DEFAULT_TOKEN_SPOT_USD.SOL;
      return {
        pricesUsd,
        pricesByAddress,
        poolLiquidityUsd,
        poolLiquidityByAddress,
        solSpotUsd: solUsd,
        ethSpotUsd: solUsd,
        source: "solana-dex",
        updatedAt: new Date().toISOString(),
      };
    }
  } catch {
    // Fallback
  }

  return {
    pricesUsd: { ...DEFAULT_TOKEN_SPOT_USD },
    poolLiquidityUsd: { ...DEFAULT_POOL_LIQUIDITY_USD },
    solSpotUsd: DEFAULT_TOKEN_SPOT_USD.SOL,
    ethSpotUsd: DEFAULT_TOKEN_SPOT_USD.SOL,
    source: "fallback",
  };
}
