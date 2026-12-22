import { NextResponse } from "next/server";
import { isValidSolanaAddress } from "@/lib/solana";
import { inspectWalletStandingOnchain } from "@/lib/standing";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const wallet = (url.searchParams.get("wallet") || "").trim();
  if (!isValidSolanaAddress(wallet)) {
    return NextResponse.json(
      {
        error: "INVALID_WALLET_ADDRESS",
        hint: "Pass ?wallet=<Base58 Solana Mainnet address>",
      },
      { status: 400 }
    );
  }
  try {
    const standing = await inspectWalletStandingOnchain(wallet);
    return NextResponse.json(standing, {
      headers: { "Cache-Control": "public, max-age=15, s-maxage=20" },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "STANDING_LOOKUP_FAILED" },
      { status: 500 }
    );
  }
}
