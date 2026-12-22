import { NextRequest, NextResponse } from "next/server";
import { BRAND, INTP_CONTRACT_ADDRESS } from "@/config/brand";
import { isValidSolanaAddress } from "@/lib/solana";
import {
  DEFAULT_POOL_LIQUIDITY_USD,
  DEFAULT_TOKEN_SPOT_USD,
  type LiveSpotSnapshot,
} from "@/lib/spotPricing";
import { SOLANA_TOKEN_ADDRESSES, SOLANA_TOKEN_PRESETS } from "@/lib/tokens";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const rawTokens = url.searchParams.get("tokens") || "";
  const extraTokens = rawTokens
    .split(",")
    .map((s) => s.trim())
    .filter(isValidSolanaAddress)
    .slice(0, 12);

  const presetAddresses = SOLANA_TOKEN_PRESETS.map((t) => t.address);
  const allAddrs = Array.from(new Set([...presetAddresses, ...extraTokens]));

  const pricesUsd: Record<string, number> = { ...DEFAULT_TOKEN_SPOT_USD };
  const pricesByAddress: Record<string, number> = {};
  const volumes24hUsd: Record<string, number> = {};
  const poolLiquidityUsd: Record<string, number> = { ...DEFAULT_POOL_LIQUIDITY_USD };
  const poolLiquidityByAddress: Record<string, number> = {};
  let source: LiveSpotSnapshot["source"] = "fallback";

  const [dsSettled, binanceSettled] = await Promise.allSettled([
    fetch(`https://api.dexscreener.com/latest/dex/tokens/${allAddrs.join(",")}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(4_500),
    }),
    fetch("https://api.binance.com/api/v3/ticker/price?symbol=SOLUSDT", {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(3_500),
    }),
  ]);

  if (binanceSettled.status === "fulfilled" && binanceSettled.value.ok) {
    try {
      const bJson = (await binanceSettled.value.json()) as { price?: string };
      const solP = Number(bJson?.price);
      if (Number.isFinite(solP) && solP > 5) {
        pricesUsd.SOL = solP;
        pricesUsd.WSOL = solP;
        pricesByAddress[SOLANA_TOKEN_ADDRESSES.SOL] = solP;
        source = "binance";
      }
    } catch {
      // Optional
    }
  }

  if (dsSettled.status === "fulfilled" && dsSettled.value.ok) {
    try {
      const dsJson = (await dsSettled.value.json()) as {
        pairs?: Array<{
          chainId?: string;
          baseToken?: { address?: string; symbol?: string };
          priceUsd?: string;
          volume?: { h24?: number };
          liquidity?: { usd?: number };
        }>;
      };
      const bestLiqByAddr = new Map<string, number>();

      for (const pair of dsJson?.pairs || []) {
        if (pair?.chainId !== "solana") continue;
        const addr = (pair.baseToken?.address || "").trim();
        const sym = (pair.baseToken?.symbol || "").trim().toUpperCase();
        const price = Number(pair.priceUsd);
        const liq = Number(pair.liquidity?.usd || 0);
        const vol = Number(pair.volume?.h24 || 0);

        if (!addr || !Number.isFinite(price) || price <= 0) continue;

        const prevBest = bestLiqByAddr.get(addr) || 0;
        if (liq >= prevBest) {
          bestLiqByAddr.set(addr, liq);
          pricesByAddress[addr] = price;
          if (sym) pricesUsd[sym] = price;
          if (addr === SOLANA_TOKEN_ADDRESSES.SOL) {
            pricesUsd.SOL = price;
            pricesUsd.WSOL = price;
          }
          if (INTP_CONTRACT_ADDRESS && addr === INTP_CONTRACT_ADDRESS.trim()) {
            pricesUsd[BRAND.tokenCode] = price;
          }
          source = "solana-dex";
        }

        if (liq >= 500) {
          poolLiquidityByAddress[addr] = Math.max(poolLiquidityByAddress[addr] || 0, liq);
          if (sym) poolLiquidityUsd[sym] = Math.max(poolLiquidityUsd[sym] || 0, liq);
        }
        if (vol > 0 && sym) {
          volumes24hUsd[sym] = Math.max(volumes24hUsd[sym] || 0, vol);
          if (INTP_CONTRACT_ADDRESS && addr === INTP_CONTRACT_ADDRESS.trim()) {
            volumes24hUsd[BRAND.tokenCode] = Math.max(volumes24hUsd[BRAND.tokenCode] || 0, vol);
          }
        }
      }
    } catch {
      // Optional
    }
  }

  pricesUsd.USDC = 1;
  pricesUsd.USDT = 1;
  pricesByAddress[SOLANA_TOKEN_ADDRESSES.USDC] = 1;
  pricesByAddress[SOLANA_TOKEN_ADDRESSES.USDT] = 1;
  poolLiquidityByAddress[SOLANA_TOKEN_ADDRESSES.USDC] = 250_000_000;
  poolLiquidityByAddress[SOLANA_TOKEN_ADDRESSES.USDT] = 140_000_000;

  const solSpotUsd = pricesUsd.SOL || DEFAULT_TOKEN_SPOT_USD.SOL;
  const payload: LiveSpotSnapshot = {
    pricesUsd,
    pricesByAddress,
    volumes24hUsd,
    poolLiquidityUsd,
    poolLiquidityByAddress,
    solSpotUsd,
    ethSpotUsd: solSpotUsd,
    source,
    updatedAt: new Date().toISOString(),
  };

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "public, max-age=10, s-maxage=15" },
  });
}
