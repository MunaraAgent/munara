import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getRuntimeDiagnostics } from "@/config/env";
import { isValidSolanaAddress } from "@/lib/solana";
import { checkRateLimit, issueSiweNonce } from "@/server/auth/session";

const bodySchema = z.object({
  walletAddress: z.string().trim().refine(isValidSolanaAddress, "Invalid Solana address"),
  chainId: z.number().int().positive().optional(),
  isSimulation: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`nonce:${ip}`, 30, 60_000)) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  try {
    const json = await req.json();
    const parsed = bodySchema.parse(json);
    const diag = getRuntimeDiagnostics();
    const { nonce, expiresAt } = await issueSiweNonce({
      walletAddress: parsed.walletAddress,
      chainId: parsed.chainId ?? diag.chainId,
      isSimulation: parsed.isSimulation && diag.isSimulationMode,
    });

    return NextResponse.json({
      nonce,
      expiresAt,
      chainId: parsed.chainId ?? diag.chainId,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "INVALID_REQUEST" },
      { status: 400 }
    );
  }
}
