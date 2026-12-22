import { BRAND, INTP_CONTRACT_ADDRESS } from "@/config/brand";
import { isValidSolanaAddress } from "@/lib/solana";

export type TokenAssetCategory = "CORE" | "PROTOCOL" | "DEFI" | "ECOSYSTEM";

export interface TokenDescriptor {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  isSimulationPreset: boolean;
  category?: TokenAssetCategory;
}

/**
 * Canonical Wrapped/Native SOL mint sentinel on Solana Mainnet (`mainnet-beta`).
 */
export const NATIVE_SOL_MINT = "So11111111111111111111111111111111111111112";
export const NATIVE_ETH_ADDRESS = NATIVE_SOL_MINT;

export const SOLANA_TOKEN_ADDRESSES = {
  SOL: NATIVE_SOL_MINT,
  USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  USDT: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  RAY: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
  JTO: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
  PYTH: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
} as const;

export const DEFAULT_SOLANA_TOKEN_ADDRESSES = SOLANA_TOKEN_ADDRESSES;

export function isNativeSolAddress(addr: string): boolean {
  return Boolean(addr) && addr.trim() === NATIVE_SOL_MINT;
}

export const isNativeEthAddress = isNativeSolAddress;

export const SOLANA_TOKEN_PRESETS: readonly TokenDescriptor[] = [
  {
    address: SOLANA_TOKEN_ADDRESSES.SOL,
    symbol: "SOL",
    name: "Native Solana",
    decimals: 9,
    isSimulationPreset: false,
    category: "CORE",
  },
  {
    address: SOLANA_TOKEN_ADDRESSES.USDC,
    symbol: "USDC",
    name: "USD Coin · Solana Mainnet",
    decimals: 6,
    isSimulationPreset: false,
    category: "CORE",
  },
  {
    address: SOLANA_TOKEN_ADDRESSES.USDT,
    symbol: "USDT",
    name: "Tether USD · Solana Mainnet",
    decimals: 6,
    isSimulationPreset: false,
    category: "CORE",
  },
  ...(INTP_CONTRACT_ADDRESS
    ? [
        {
          address: INTP_CONTRACT_ADDRESS,
          symbol: BRAND.tokenCode,
          name: "Munara Protocol Token",
          decimals: 6,
          isSimulationPreset: false,
          category: "PROTOCOL" as const,
        },
      ]
    : []),
  {
    address: SOLANA_TOKEN_ADDRESSES.JUP,
    symbol: "JUP",
    name: "Jupiter · Solana DeFi",
    decimals: 6,
    isSimulationPreset: false,
    category: "DEFI",
  },
  {
    address: SOLANA_TOKEN_ADDRESSES.RAY,
    symbol: "RAY",
    name: "Raydium · Solana AMM",
    decimals: 6,
    isSimulationPreset: false,
    category: "DEFI",
  },
  {
    address: SOLANA_TOKEN_ADDRESSES.JTO,
    symbol: "JTO",
    name: "Jito Network · Solana MEV",
    decimals: 9,
    isSimulationPreset: false,
    category: "DEFI",
  },
  {
    address: SOLANA_TOKEN_ADDRESSES.PYTH,
    symbol: "PYTH",
    name: "Pyth Network · Oracle",
    decimals: 6,
    isSimulationPreset: false,
    category: "ECOSYSTEM",
  },
  {
    address: SOLANA_TOKEN_ADDRESSES.BONK,
    symbol: "BONK",
    name: "Bonk · Solana Ecosystem",
    decimals: 5,
    isSimulationPreset: false,
    category: "ECOSYSTEM",
  },
];

export const DEFAULT_SOLANA_TOKEN_PRESETS = SOLANA_TOKEN_PRESETS;
export const SIMULATION_TOKEN_PRESETS = SOLANA_TOKEN_PRESETS;

export function isValidTokenAddress(addr: string): boolean {
  return isValidSolanaAddress(addr);
}

export const isValidEvmAddress = isValidTokenAddress;

export function shortenAddress(addr: string, chars = 4): string {
  const clean = (addr || "").trim();
  if (!clean || clean.length < chars * 2 + 3) return clean;
  return `${clean.slice(0, chars)}…${clean.slice(-chars)}`;
}

/**
 * Reads live SPL / Token-2022 mint decimals & token program owner directly from Solana Mainnet RPC.
 */
export async function fetchSolanaMintMetadata(
  mintAddress: string,
  rpcUrl = "https://solana-rpc.publicnode.com"
): Promise<{ decimals: number; programId: string } | null> {
  const mint = (mintAddress || "").trim();
  if (!isValidSolanaAddress(mint)) return null;
  if (isNativeSolAddress(mint)) {
    return { decimals: 9, programId: "11111111111111111111111111111111" };
  }
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getAccountInfo",
        params: [mint, { encoding: "jsonParsed" }],
      }),
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      result?: {
        value?: {
          owner?: string;
          data?: { parsed?: { info?: { decimals?: number } } };
        } | null;
      };
    };
    const val = json?.result?.value;
    const decimals = val?.data?.parsed?.info?.decimals;
    const owner = val?.owner;
    if (typeof decimals === "number" && decimals >= 0 && decimals <= 18 && owner) {
      return { decimals, programId: owner };
    }
  } catch {
    // Fallback
  }
  return null;
}
