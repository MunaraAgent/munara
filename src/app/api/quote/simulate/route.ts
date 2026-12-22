import { NextResponse } from "next/server";
import { fetchLiveSpotPricesUsd } from "@/lib/spotPricing";
import { simulateDeterministicOtcQuote } from "@/lib/standing";

export async function GET(request: Request) {
  const url = new URL(request.url);
  try {
    const spotSnapshot = await fetchLiveSpotPricesUsd();
    const holderRaw = url.searchParams.get("holderTier");
    const result = simulateDeterministicOtcQuote({
      side: url.searchParams.get("side") || "SELL",
      baseSymbol: url.searchParams.get("base") || "SOL",
      quoteSymbol: url.searchParams.get("quote") || "USDC",
      quantity: url.searchParams.get("quantity") || "25",
      holderTier: holderRaw === "true" || holderRaw === "1",
      spotSnapshot,
    });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "public, max-age=15, s-maxage=20" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "SIMULATION_FAILED" },
      { status: 400 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const spotSnapshot = await fetchLiveSpotPricesUsd();
    const result = simulateDeterministicOtcQuote({
      side: typeof body.side === "string" ? body.side : "SELL",
      baseSymbol: typeof body.baseSymbol === "string" ? body.baseSymbol : "SOL",
      quoteSymbol: typeof body.quoteSymbol === "string" ? body.quoteSymbol : "USDC",
      quantity:
        typeof body.quantity === "string" || typeof body.quantity === "number"
          ? String(body.quantity)
          : "25",
      holderTier: Boolean(body.holderTier),
      spotSnapshot,
    });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "SIMULATION_FAILED" },
      { status: 400 }
    );
  }
}
