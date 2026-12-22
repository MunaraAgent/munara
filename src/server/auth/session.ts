import { cookies } from "next/headers";
import { repo } from "@/server/db/store";
import type { UserRecord, WalletSessionRecord } from "@/lib/types";
import {
  SESSION_COOKIE_NAME,
  checkRateLimit,
  hashSessionToken,
  issueSiweNonce,
  verifySiweAndCreateSession,
} from "./session-core";

export {
  SESSION_COOKIE_NAME,
  checkRateLimit,
  hashSessionToken,
  issueSiweNonce,
  verifySiweAndCreateSession,
};

export async function getAuthenticatedContext(): Promise<{
  user: UserRecord;
  session: WalletSessionRecord;
} | null> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;
  const tokenHash = hashSessionToken(raw);
  return repo.findSessionByTokenHash(tokenHash);
}
