import { isValidSolanaAddress, verifySolanaEd25519Signature } from "@/lib/solana";

export interface SiweMessageFields {
  domain: string;
  address: string;
  statement: string;
  uri: string;
  version: string;
  chainId: number;
  nonce: string;
  issuedAt: string;
  expirationTime?: string;
}

export function buildSiweMessage(fields: SiweMessageFields): string {
  const lines = [
    `${fields.domain} wants you to sign in with your Solana account:`,
    fields.address.trim(),
    "",
    fields.statement,
    "",
    `URI: ${fields.uri}`,
    `Version: ${fields.version}`,
    `Cluster: mainnet-beta`,
    `Chain ID: ${fields.chainId}`,
    `Nonce: ${fields.nonce}`,
    `Issued At: ${fields.issuedAt}`,
  ];
  if (fields.expirationTime) {
    lines.push(`Expiration Time: ${fields.expirationTime}`);
  }
  return lines.join("\n");
}

export function parseSiweMessage(raw: string): SiweMessageFields | null {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  if (lines.length < 8) return null;

  const domainMatch = lines[0]?.match(/^(.+) wants you to sign in with your Solana account:$/);
  if (!domainMatch) return null;

  const domain = domainMatch[1].trim();
  const address = (lines[1] || "").trim();
  if (!isValidSolanaAddress(address)) return null;

  const kv: Record<string, string> = {};
  const statementLines: string[] = [];
  let inStatement = true;

  for (let i = 3; i < lines.length; i++) {
    const line = lines[i]!;
    if (
      inStatement &&
      (line.startsWith("URI: ") ||
        line.startsWith("Version: ") ||
        line.startsWith("Cluster: ") ||
        line.startsWith("Chain ID: "))
    ) {
      inStatement = false;
    }
    if (inStatement) {
      if (line.trim() !== "") statementLines.push(line);
      continue;
    }
    const idx = line.indexOf(": ");
    if (idx > 0) {
      kv[line.slice(0, idx).trim()] = line.slice(idx + 2).trim();
    }
  }

  const chainId = Number.parseInt(kv["Chain ID"] || "101", 10);
  if (!kv["URI"] || !kv["Nonce"] || !kv["Issued At"] || !Number.isFinite(chainId)) {
    return null;
  }

  return {
    domain,
    address,
    statement: statementLines.join(" "),
    uri: kv["URI"],
    version: kv["Version"] || "1",
    chainId,
    nonce: kv["Nonce"],
    issuedAt: kv["Issued At"],
    expirationTime: kv["Expiration Time"],
  };
}

export async function verifySiweSignature(params: {
  message: string;
  signature: string;
  expectedNonce: string;
  expectedDomain?: string;
}): Promise<{ ok: boolean; parsed?: SiweMessageFields; reason?: string }> {
  const parsed = parseSiweMessage(params.message);
  if (!parsed) {
    return { ok: false, reason: "MALFORMED_SIWS_MESSAGE" };
  }
  if (parsed.nonce !== params.expectedNonce) {
    return { ok: false, reason: "NONCE_MISMATCH" };
  }
  if (params.expectedDomain && parsed.domain !== params.expectedDomain) {
    return { ok: false, reason: "DOMAIN_MISMATCH" };
  }
  if (parsed.expirationTime) {
    const exp = Date.parse(parsed.expirationTime);
    if (!Number.isNaN(exp) && exp < Date.now()) {
      return { ok: false, reason: "SIWS_MESSAGE_EXPIRED" };
    }
  }

  const valid = await verifySolanaEd25519Signature({
    address: parsed.address,
    message: params.message,
    signature: params.signature,
  });

  if (!valid) {
    return { ok: false, reason: "INVALID_ED25519_SIGNATURE" };
  }
  return { ok: true, parsed };
}
