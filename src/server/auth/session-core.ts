import crypto from "node:crypto";
import { getServerEnv } from "@/config/env";
import { verifySiweSignature } from "@/lib/siwe";
import { refreshUserIntpEligibility } from "@/server/chain/verifier";
import { repo } from "@/server/db/store";
import type { UserRecord, WalletSessionRecord } from "@/lib/types";

export const SESSION_COOKIE_NAME = "munara_session";
const NONCE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(key: string, maxRequests = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const timestamps = (rateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRequests) {
    rateBuckets.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  return true;
}

export function hashSessionToken(rawToken: string): string {
  const secret = getServerEnv().SESSION_SECRET;
  return crypto.createHmac("sha256", secret).update(rawToken).digest("hex");
}

export async function issueSiweNonce(params: {
  walletAddress: string;
  chainId: number;
  isSimulation?: boolean;
}): Promise<{ nonce: string; expiresAt: string }> {
  const nonce = crypto.randomBytes(16).toString("hex");
  const expiresAt = new Date(Date.now() + NONCE_TTL_MS).toISOString();
  await repo.createNonceSession({
    walletAddress: params.walletAddress.trim(),
    nonce,
    chainId: params.chainId,
    expiresAt,
    isSimulation: false,
  });
  return { nonce, expiresAt };
}

export async function verifySiweAndCreateSession(params: {
  message: string;
  signature: string;
  nonce: string;
}): Promise<{
  ok: boolean;
  reason?: string;
  rawSessionToken?: string;
  expiresAt?: string;
  user?: UserRecord;
  session?: WalletSessionRecord;
}> {
  const verification = await verifySiweSignature({
    message: params.message,
    signature: params.signature,
    expectedNonce: params.nonce,
  });

  if (!verification.ok || !verification.parsed) {
    return { ok: false, reason: verification.reason || "SIWS_INVALID" };
  }

  const wallet = verification.parsed.address.trim();
  const user = await repo.upsertUserByWallet(wallet);

  const rawSessionToken = crypto.randomBytes(32).toString("base64url");
  const sessionTokenHash = hashSessionToken(rawSessionToken);
  const sessionExpiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

  const consumed = await repo.consumeNonceAndActivateSession({
    nonce: params.nonce,
    walletAddress: wallet,
    userId: user.id,
    sessionTokenHash,
    sessionExpiresAt,
  });

  if (!consumed.ok || !consumed.session) {
    return { ok: false, reason: consumed.reason || "NONCE_CONSUME_FAILED" };
  }

  // Immediately verify account against live Solana Mainnet RPC (mainnet-beta)
  try {
    const liveAccess = await refreshUserIntpEligibility({
      userId: user.id,
      walletAddress: wallet,
    });
    await repo.saveTokenAccess(liveAccess);
  } catch {
    await repo.getOrInitTokenAccess(user.id, wallet);
  }

  return {
    ok: true,
    rawSessionToken,
    expiresAt: sessionExpiresAt,
    user,
    session: consumed.session,
  };
}

export async function getAuthenticatedContextFromCookieHeader(
  cookieHeader: string | null
): Promise<{ user: UserRecord; session: WalletSessionRecord } | null> {
  if (!cookieHeader) return null;
  const cookiesList = cookieHeader.split(";").map((c) => c.trim());
  const match = cookiesList.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!match) return null;
  const rawToken = decodeURIComponent(match.slice(SESSION_COOKIE_NAME.length + 1));
  if (!rawToken) return null;
  return repo.findSessionByTokenHash(hashSessionToken(rawToken));
}
