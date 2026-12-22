import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  SESSION_COOKIE_NAME,
  checkRateLimit,
  verifySiweAndCreateSession,
} from "@/server/auth/session";

const verifySchema = z.object({
  message: z.string().min(40).max(4000),
  signature: z.string().trim().min(60).max(256),
  nonce: z.string().min(16).max(128),
});

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") || "local";
  if (!checkRateLimit(`verify:${ip}`, 25, 60_000)) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  try {
    const body = verifySchema.parse(await req.json());
    const result = await verifySiweAndCreateSession({
      message: body.message,
      signature: body.signature,
      nonce: body.nonce,
    });

    if (!result.ok || !result.rawSessionToken || !result.user || !result.expiresAt) {
      return NextResponse.json(
        { error: result.reason || "AUTHENTICATION_FAILED" },
        { status: 401 }
      );
    }

    const res = NextResponse.json({
      authenticated: true,
      user: result.user,
      isSimulation: result.session?.isSimulation ?? false,
      expiresAt: result.expiresAt,
    });

    res.cookies.set(SESSION_COOKIE_NAME, result.rawSessionToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      expires: new Date(result.expiresAt),
    });

    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "INVALID_PAYLOAD" },
      { status: 400 }
    );
  }
}
