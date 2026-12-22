/**
 * Pure TypeScript Base58, WebCrypto Ed25519, Solana RPC helpers, and Browser Wallet Provider connector.
 * Runs identically in browsers, Node.js 22+, Vitest, and Cloudflare Workers.
 */

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE58_ALPHABET.length; i++) {
  BASE58_MAP[BASE58_ALPHABET.charCodeAt(i)] = i;
}

export const SOLANA_PROGRAM_IDS = {
  SYSTEM: "11111111111111111111111111111111",
  SPL_TOKEN: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  TOKEN_2022: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  ASSOCIATED_TOKEN: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  MEMO: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
} as const;

/**
 * Deterministic 64-bit FNV-1a hash used to bind order and payment intent IDs inside sBPF instruction data.
 */
export function deriveIdentifierNonceU64(id: string): bigint {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const bytes = new TextEncoder().encode(id.trim());
  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i]!);
    hash = (hash * prime) & 0xffffffffffffffffn;
  }
  return hash === 0n ? 1n : hash;
}

export function decodeBase64Bytes(b64: string): Uint8Array | null {
  try {
    const clean = (b64 || "").trim();
    if (!clean) return null;
    if (typeof atob === "function") {
      const bin = atob(clean);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    }
    return new Uint8Array(Buffer.from(clean, "base64"));
  } catch {
    return null;
  }
}

export function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) {
    zeros += 1;
  }

  const size = Math.ceil(((bytes.length - zeros) * 138) / 100) + 1;
  const b58 = new Uint8Array(size);
  let length = 0;

  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i]!;
    let j = 0;
    for (let k = size - 1; (carry !== 0 || j < length) && k >= 0; k--, j++) {
      carry += 256 * b58[k]!;
      b58[k] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    length = j;
  }

  let it = size - length;
  while (it < size && b58[it] === 0) {
    it += 1;
  }

  let out = "1".repeat(zeros);
  for (; it < size; it++) {
    out += BASE58_ALPHABET[b58[it]!];
  }
  return out;
}

export function decodeBase58(input: string): Uint8Array | null {
  const str = (input || "").trim();
  if (!str) return new Uint8Array(0);

  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") {
    zeros += 1;
  }

  const size = Math.ceil(((str.length - zeros) * 733) / 1000) + 1;
  const b256 = new Uint8Array(size);
  let length = 0;

  for (let i = zeros; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 128) return null;
    const val = BASE58_MAP[code]!;
    if (val < 0) return null;

    let carry = val;
    let j = 0;
    for (let k = size - 1; (carry !== 0 || j < length) && k >= 0; k--, j++) {
      carry += 58 * b256[k]!;
      b256[k] = carry % 256;
      carry = Math.floor(carry / 256);
    }
    length = j;
  }

  let it = size - length;
  while (it < size && b256[it] === 0) {
    it += 1;
  }

  const out = new Uint8Array(zeros + (size - it));
  let pos = zeros;
  while (it < size) {
    out[pos++] = b256[it++]!;
  }
  return out;
}

export function isValidSolanaAddress(value: string): boolean {
  const trimmed = (value || "").trim();
  if (trimmed.length < 32 || trimmed.length > 44) return false;
  const decoded = decodeBase58(trimmed);
  return decoded !== null && decoded.length === 32;
}

export function isValidSolanaSignature(value: string): boolean {
  const trimmed = (value || "").trim();
  if (trimmed.length < 64 || trimmed.length > 96) return false;
  const decoded = decodeBase58(trimmed);
  return decoded !== null && decoded.length === 64;
}

/**
 * Preserves exact Solana Base58 case (never .toLowerCase()!).
 */
export function normalizeAddress(value: string): string {
  return (value || "").trim();
}

export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return a.trim() === b.trim();
}

export function decodeSignatureBytes(sig: string): Uint8Array | null {
  const trimmed = (sig || "").trim();
  if (!trimmed) return null;

  const b58 = decodeBase58(trimmed);
  if (b58 && b58.length === 64) {
    return b58;
  }

  if (/^(?:0x)?[0-9a-fA-F]{128}$/.test(trimmed)) {
    const clean = trimmed.replace(/^0x/, "");
    const out = new Uint8Array(64);
    for (let i = 0; i < 64; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  try {
    if (typeof atob === "function") {
      const bin = atob(trimmed);
      if (bin.length === 64) {
        const out = new Uint8Array(64);
        for (let i = 0; i < 64; i++) out[i] = bin.charCodeAt(i);
        return out;
      }
    }
  } catch {
    // Ignore non-base64 strings
  }

  return null;
}

export async function verifySolanaEd25519SignatureBytes(params: {
  address: string;
  messageBytes: Uint8Array;
  signatureBytes: Uint8Array;
}): Promise<boolean> {
  const pubBytes = decodeBase58(params.address);
  if (!pubBytes || pubBytes.length !== 32) return false;
  if (!params.signatureBytes || params.signatureBytes.length !== 64) return false;
  if (params.signatureBytes.every((b) => b === 0)) return false;

  try {
    const cryptoKey = await globalThis.crypto.subtle.importKey(
      "raw",
      pubBytes as BufferSource,
      { name: "Ed25519" },
      false,
      ["verify"]
    );
    return await globalThis.crypto.subtle.verify(
      "Ed25519",
      cryptoKey,
      params.signatureBytes as BufferSource,
      params.messageBytes as BufferSource
    );
  } catch {
    return false;
  }
}

export async function verifySolanaEd25519Signature(params: {
  address: string;
  message: string;
  signature: string;
}): Promise<boolean> {
  const sigBytes = decodeSignatureBytes(params.signature);
  if (!sigBytes || sigBytes.length !== 64) return false;
  const msgBytes = new TextEncoder().encode(params.message);
  return verifySolanaEd25519SignatureBytes({
    address: params.address,
    messageBytes: msgBytes,
    signatureBytes: sigBytes,
  });
}

export interface ParsedWireInstructionAccount {
  pubkey: string;
  isSigner: boolean;
}

export interface ParsedWireInstruction {
  programId: string;
  accounts: ParsedWireInstructionAccount[];
  data: Uint8Array;
}

export interface ParsedSolanaWireTransaction {
  signatures: Array<{
    pubkey: string;
    signature: Uint8Array;
    isPresent: boolean;
  }>;
  accountKeys: string[];
  recentBlockhash: string;
  instructions: ParsedWireInstruction[];
  messageBytes: Uint8Array;
}

function readCompactU16(
  bytes: Uint8Array,
  offset: number
): { value: number; nextOffset: number } | null {
  if (offset >= bytes.length) return null;
  const b0 = bytes[offset]!;
  if ((b0 & 0x80) === 0) {
    return { value: b0, nextOffset: offset + 1 };
  }
  if (offset + 1 >= bytes.length) return null;
  const b1 = bytes[offset + 1]!;
  if ((b1 & 0x80) === 0) {
    return { value: (b0 & 0x7f) | (b1 << 7), nextOffset: offset + 2 };
  }
  if (offset + 2 >= bytes.length) return null;
  const b2 = bytes[offset + 2]!;
  if ((b2 & 0xfc) !== 0) return null;
  return {
    value: (b0 & 0x7f) | ((b1 & 0x7f) << 7) | (b2 << 14),
    nextOffset: offset + 3,
  };
}

/**
 * Zero-dependency binary parser for Solana legacy wire-format transactions (`Transaction.serialize()`).
 * Extracts exact `messageBytes` slice for Ed25519 signature verification plus compiled instructions.
 */
export function parseSolanaLegacyWireTransaction(
  bytes: Uint8Array
): ParsedSolanaWireTransaction | null {
  const sigCountRes = readCompactU16(bytes, 0);
  if (!sigCountRes || sigCountRes.value < 1 || sigCountRes.value > 16) return null;
  const sigCount = sigCountRes.value;
  let off = sigCountRes.nextOffset;

  if (off + sigCount * 64 + 4 > bytes.length) return null;
  const rawSigs: Uint8Array[] = [];
  for (let i = 0; i < sigCount; i++) {
    rawSigs.push(bytes.subarray(off, off + 64));
    off += 64;
  }

  const messageStart = off;
  const messageBytes = bytes.subarray(messageStart);
  if (messageBytes.length < 68) return null;

  // Reject versioned v0 prefix bit here; OTC co-signed swaps use deterministic legacy Message format
  if ((bytes[off]! & 0x80) !== 0) return null;
  const numRequiredSignatures = bytes[off]!;
  const numReadonlySigned = bytes[off + 1]!;
  const numReadonlyUnsigned = bytes[off + 2]!;
  off += 3;

  if (numRequiredSignatures !== sigCount) return null;

  const acctCountRes = readCompactU16(bytes, off);
  if (!acctCountRes || acctCountRes.value < numRequiredSignatures || acctCountRes.value > 64) {
    return null;
  }
  const acctCount = acctCountRes.value;
  if (numReadonlySigned > numRequiredSignatures || numReadonlyUnsigned > acctCount) {
    return null;
  }
  off = acctCountRes.nextOffset;

  if (off + acctCount * 32 + 32 > bytes.length) return null;
  const accountKeys: string[] = [];
  for (let i = 0; i < acctCount; i++) {
    accountKeys.push(encodeBase58(bytes.subarray(off, off + 32)));
    off += 32;
  }

  const recentBlockhash = encodeBase58(bytes.subarray(off, off + 32));
  off += 32;

  const ixCountRes = readCompactU16(bytes, off);
  if (!ixCountRes || ixCountRes.value > 32) return null;
  const ixCount = ixCountRes.value;
  off = ixCountRes.nextOffset;

  const instructions: ParsedWireInstruction[] = [];
  for (let i = 0; i < ixCount; i++) {
    if (off >= bytes.length) return null;
    const programIdIndex = bytes[off]!;
    off += 1;
    if (programIdIndex >= accountKeys.length) return null;

    const ixAcctRes = readCompactU16(bytes, off);
    if (!ixAcctRes || off + ixAcctRes.value > bytes.length) return null;
    off = ixAcctRes.nextOffset;
    if (off + ixAcctRes.value > bytes.length) return null;

    const accounts: ParsedWireInstructionAccount[] = [];
    for (let j = 0; j < ixAcctRes.value; j++) {
      const acctIdx = bytes[off + j]!;
      if (acctIdx >= accountKeys.length) return null;
      accounts.push({
        pubkey: accountKeys[acctIdx]!,
        isSigner: acctIdx < numRequiredSignatures,
      });
    }
    off += ixAcctRes.value;

    const dataLenRes = readCompactU16(bytes, off);
    if (!dataLenRes) return null;
    off = dataLenRes.nextOffset;
    if (off + dataLenRes.value > bytes.length) return null;
    const data = bytes.subarray(off, off + dataLenRes.value);
    off += dataLenRes.value;

    instructions.push({
      programId: accountKeys[programIdIndex]!,
      accounts,
      data,
    });
  }

  if (off !== bytes.length) return null;

  const signatures = rawSigs.map((sig, idx) => ({
    pubkey: accountKeys[idx]!,
    signature: sig,
    isPresent: !sig.every((b) => b === 0),
  }));

  return {
    signatures,
    accountKeys,
    recentBlockhash,
    instructions,
    messageBytes,
  };
}

export interface InjectedSolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  isConnected?: boolean;
  publicKey?: { toString(): string; toBase58?(): string };
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  off?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
  connect: (opts?: { onlyIfTrusted?: boolean }) => Promise<{ publicKey?: { toString(): string; toBase58?(): string } } | void>;
  disconnect?: () => Promise<void>;
  signMessage?: (
    message: Uint8Array,
    display?: "utf8" | "hex"
  ) => Promise<{ signature: Uint8Array } | Uint8Array>;
  signTransaction?: <T>(transaction: T) => Promise<T>;
  signAndSendTransaction?: <T>(
    transaction: T,
    options?: { skipPreflight?: boolean; preflightCommitment?: string }
  ) => Promise<{ signature: string } | string>;
}

export interface DetectedSolanaWallet {
  id: "phantom" | "solflare" | "backpack" | "injected";
  name: string;
  installUrl: string;
  installed: boolean;
  provider: InjectedSolanaProvider | null;
}

export function detectSolanaWallets(): DetectedSolanaWallet[] {
  const w =
    typeof window !== "undefined"
      ? (window as unknown as {
          phantom?: { solana?: InjectedSolanaProvider };
          solflare?: InjectedSolanaProvider;
          backpack?: { solana?: InjectedSolanaProvider };
          solana?: InjectedSolanaProvider;
        })
      : {};

  const phantomProv =
    w.phantom?.solana?.isPhantom
      ? w.phantom.solana
      : w.solana?.isPhantom
        ? w.solana
        : null;
  const solflareProv =
    w.solflare?.isSolflare
      ? w.solflare
      : w.solana?.isSolflare
        ? w.solana
        : null;
  const backpackProv =
    w.backpack?.solana
      ? w.backpack.solana
      : w.solana?.isBackpack
        ? w.solana
        : null;

  const list: DetectedSolanaWallet[] = [
    {
      id: "phantom",
      name: "Phantom",
      installUrl: "https://phantom.app/",
      installed: Boolean(phantomProv),
      provider: phantomProv,
    },
    {
      id: "solflare",
      name: "Solflare",
      installUrl: "https://solflare.com/",
      installed: Boolean(solflareProv),
      provider: solflareProv,
    },
    {
      id: "backpack",
      name: "Backpack",
      installUrl: "https://backpack.app/",
      installed: Boolean(backpackProv),
      provider: backpackProv,
    },
  ];

  if (w.solana && !phantomProv && !solflareProv && !backpackProv) {
    list.push({
      id: "injected",
      name: "Solana Browser Wallet",
      installUrl: "https://phantom.app/",
      installed: true,
      provider: w.solana,
    });
  }

  return list;
}

export function getInjectedSolanaProvider(): InjectedSolanaProvider | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    phantom?: { solana?: InjectedSolanaProvider };
    solflare?: InjectedSolanaProvider;
    backpack?: { solana?: InjectedSolanaProvider };
    solana?: InjectedSolanaProvider;
  };
  if (w.phantom?.solana?.isPhantom) return w.phantom.solana;
  if (w.solflare?.isSolflare) return w.solflare;
  if (w.backpack?.solana) return w.backpack.solana;
  if (w.solana) return w.solana;
  return null;
}

export function getPreferredSolanaProvider(
  preferredId?: string | null
): InjectedSolanaProvider | null {
  if (preferredId) {
    const match = detectSolanaWallets().find(
      (w) => w.id === preferredId && w.installed && w.provider
    );
    if (match?.provider) return match.provider;
  }
  return getInjectedSolanaProvider();
}

export async function connectSolanaProvider(
  provider: InjectedSolanaProvider
): Promise<string> {
  const resp = await provider.connect();
  const address = (
    (resp && typeof resp === "object" && "publicKey" in resp && resp.publicKey
      ? resp.publicKey.toBase58?.() || resp.publicKey.toString()
      : provider.publicKey?.toBase58?.() || provider.publicKey?.toString()) || ""
  ).trim();
  if (!isValidSolanaAddress(address)) {
    throw new Error("Solana wallet did not return a valid Mainnet address.");
  }
  return address;
}

export async function connectSolanaBrowserWallet(): Promise<{
  provider: InjectedSolanaProvider;
  address: string;
}> {
  const provider = getInjectedSolanaProvider();
  if (!provider) {
    throw new Error(
      "No Solana browser wallet detected. Install Phantom, Solflare, or Backpack to sign in on Solana Mainnet."
    );
  }
  const resp = await provider.connect();
  const address = (
    (resp && typeof resp === "object" && "publicKey" in resp && resp.publicKey
      ? resp.publicKey.toString()
      : provider.publicKey?.toString()) || ""
  ).trim();
  if (!isValidSolanaAddress(address)) {
    throw new Error("Solana wallet did not return a valid Mainnet address.");
  }
  return { provider, address };
}

export async function signSolanaUtf8Message(
  provider: InjectedSolanaProvider,
  message: string
): Promise<string> {
  if (typeof provider.signMessage !== "function") {
    throw new Error("Connected Solana wallet does not support off-chain message signing.");
  }
  const msgBytes = new TextEncoder().encode(message);
  const rawSig = await provider.signMessage(msgBytes, "utf8");
  const sigBytes =
    rawSig instanceof Uint8Array
      ? rawSig
      : rawSig && typeof rawSig === "object" && "signature" in rawSig
      ? new Uint8Array(rawSig.signature)
      : null;
  if (!sigBytes || sigBytes.length !== 64) {
    throw new Error("Wallet returned an invalid Ed25519 signature.");
  }
  return encodeBase58(sigBytes);
}
