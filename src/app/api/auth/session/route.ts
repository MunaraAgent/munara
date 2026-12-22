import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getRuntimeDiagnostics } from "@/config/env";
import {
  SESSION_COOKIE_NAME,
  getAuthenticatedContext,
  hashSessionToken,
} from "@/server/auth/session";
import { repo } from "@/server/db/store";

export async function GET() {
  const diag = getRuntimeDiagnostics();
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({
      authenticated: false,
      diagnostics: diag,
    });
  }

  const quota = await repo.getSlotQuotaState(ctx.user.id, ctx.user.walletAddress);
  const tokenAccess = await repo.getOrInitTokenAccess(ctx.user.id, ctx.user.walletAddress);

  return NextResponse.json({
    authenticated: true,
    user: ctx.user,
    session: {
      chainId: ctx.session.chainId,
      isSimulation: ctx.session.isSimulation,
      expiresAt: ctx.session.expiresAt,
    },
    quota,
    tokenAccess,
    diagnostics: diag,
  });
}

export async function DELETE() {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE_NAME)?.value;
  if (raw) {
    await repo.revokeSessionByTokenHash(hashSessionToken(raw));
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE_NAME);
  return res;
}
