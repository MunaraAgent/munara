import { z } from "zod";
import { isValidLaunchContract, resolveLiveTokenConfig } from "@/config/token";
import { isValidSolanaAddress } from "@/lib/solana";

export const MunaraOtcProgramAddress = "6rgaSmNYwK87DpaEmj2Ya18gL4S5v4ihNMsYaXdkjwXR";

export const SOLANA_MAINNET_DEFAULTS = {
  chainId: 101,
  chainIdStr: "101",
  cluster: "mainnet-beta",
  rpcUrl: "https://solana-rpc.publicnode.com",
  fallbackRpcUrl: "https://api.mainnet-beta.solana.com",
  explorerUrl: "https://solscan.io",
  otcContractAddress: MunaraOtcProgramAddress,
  slotPaymentContractAddress: MunaraOtcProgramAddress,
  slotPaymentTokenAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // Solana Mainnet USDC (6 decimals)
  treasuryAddress: "6NJis8io6X9JMMkYJG1rSGGKDVur7Ds2jqGpDyeFuSe8",
  protocolLiquidityDeskAddress: "",
} as const;

// Alias kept so internal modules share a unified shape
export const SOLANA_EXPLORER_BASE = SOLANA_MAINNET_DEFAULTS.explorerUrl;
export const PUBLIC_ENV = SOLANA_MAINNET_DEFAULTS;

const solanaAddressOrDefault = (fallback: string) =>
  z
    .string()
    .trim()
    .optional()
    .transform((v) => {
      if (!v) return fallback;
      if (isValidSolanaAddress(v)) return v.trim();
      if (isValidLaunchContract(v)) return v.trim();
      return fallback;
    });

const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().default("https://munara.fun"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().optional().default(""),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional().default(""),
  NEXT_PUBLIC_CHAIN_ID: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : SOLANA_MAINNET_DEFAULTS.chainIdStr)),
  NEXT_PUBLIC_RPC_URL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : SOLANA_MAINNET_DEFAULTS.rpcUrl)),
  NEXT_PUBLIC_EXPLORER_URL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : SOLANA_MAINNET_DEFAULTS.explorerUrl)),
  NEXT_PUBLIC_OTC_CONTRACT_ADDRESS: solanaAddressOrDefault(
    SOLANA_MAINNET_DEFAULTS.otcContractAddress
  ),
  NEXT_PUBLIC_SLOT_PAYMENT_CONTRACT_ADDRESS: solanaAddressOrDefault(
    SOLANA_MAINNET_DEFAULTS.slotPaymentContractAddress
  ),
  NEXT_PUBLIC_INTP_TOKEN_ADDRESS: solanaAddressOrDefault(""),
  NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID: z.string().optional().default(""),
});

const serverEnvSchema = publicEnvSchema.extend({
  DATA_PROVIDER: z.enum(["local", "supabase"]).default("local"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(""),
  AI_PROVIDER: z.enum(["deterministic", "openrouter"]).default("deterministic"),
  AI_BASE_URL: z.string().default("https://openrouter.ai/api/v1"),
  AI_API_KEY: z.string().optional().default(""),
  AI_MODEL: z.string().optional().default(""),
  AI_MAX_TOKENS: z.coerce.number().int().min(64).max(1024).default(600),
  AI_MAX_ROUNDS: z.coerce.number().int().min(1).max(10).default(5),
  AI_DAILY_BUDGET_USD: z.coerce.number().min(0).max(1000).default(3),
  INTP_HOLDER_THRESHOLD: z.string().optional().default("10000"),
  INTP_BASE_AGENT_LIMIT: z.coerce.number().int().min(1).max(50).default(3),
  INTP_HOLDER_AGENT_LIMIT: z.coerce.number().int().min(3).max(100).default(10),
  PROTOCOL_BASE_FEE_BPS: z.coerce.number().int().min(0).max(50).default(20),
  PROTOCOL_HOLDER_FEE_BPS: z.coerce.number().int().min(0).max(50).default(10),
  PROTOCOL_MAX_FEE_BPS: z.coerce.number().int().min(10).max(50).default(50),
  PAID_AGENT_SLOT_PRICE_USDC: z.string().default("0.20"),
  PAID_AGENT_SLOT_DURATION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  AGENT_SLOT_PAYMENT_TOKEN_ADDRESS: solanaAddressOrDefault(
    SOLANA_MAINNET_DEFAULTS.slotPaymentTokenAddress
  ),
  PROTOCOL_TREASURY_ADDRESS: solanaAddressOrDefault(
    SOLANA_MAINNET_DEFAULTS.treasuryAddress
  ),
  SESSION_SECRET: z
    .string()
    .min(16)
    .default("munara-solana-mainnet-session-hmac-fallback-override-via-secret"),
});

export function getPublicEnv() {
  return publicEnvSchema.parse({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_CHAIN_ID: process.env.NEXT_PUBLIC_CHAIN_ID,
    NEXT_PUBLIC_RPC_URL: process.env.NEXT_PUBLIC_RPC_URL,
    NEXT_PUBLIC_EXPLORER_URL: process.env.NEXT_PUBLIC_EXPLORER_URL,
    NEXT_PUBLIC_OTC_CONTRACT_ADDRESS: process.env.NEXT_PUBLIC_OTC_CONTRACT_ADDRESS,
    NEXT_PUBLIC_SLOT_PAYMENT_CONTRACT_ADDRESS:
      process.env.NEXT_PUBLIC_SLOT_PAYMENT_CONTRACT_ADDRESS,
    NEXT_PUBLIC_INTP_TOKEN_ADDRESS: process.env.NEXT_PUBLIC_INTP_TOKEN_ADDRESS,
    NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID,
  });
}

export function getServerEnv() {
  const parsed = serverEnvSchema.parse(process.env);
  const liveCa = resolveLiveTokenConfig().ca;
  const resolvedTokenAddr = liveCa || parsed.NEXT_PUBLIC_INTP_TOKEN_ADDRESS || "";
  return {
    ...parsed,
    NEXT_PUBLIC_INTP_TOKEN_ADDRESS: resolvedTokenAddr,
  };
}

export interface RuntimeDiagnostics {
  dataProvider: "edge-sqlite" | "supabase";
  supabaseConfigured: boolean;
  aiProvider: "deterministic" | "openrouter";
  openRouterConfigured: boolean;
  chainConfigured: boolean;
  otcContractConfigured: boolean;
  slotPaymentContractConfigured: boolean;
  intpTokenConfigured: boolean;
  treasuryConfigured: boolean;
  isSimulationMode: boolean;
  chainId: number;
  chainLabel: string;
  explorerUrl: string | null;
  otcContractAddress: string | null;
  slotPaymentContractAddress: string | null;
  protocolTreasuryAddress: string | null;
}

export function getRuntimeDiagnostics(): RuntimeDiagnostics {
  const env = getServerEnv();
  const supabaseConfigured = Boolean(
    env.NEXT_PUBLIC_SUPABASE_URL &&
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      env.SUPABASE_SERVICE_ROLE_KEY
  );
  const parsedChainId = Number.parseInt(env.NEXT_PUBLIC_CHAIN_ID || "", 10);
  const chainConfigured = Boolean(
    Number.isFinite(parsedChainId) && parsedChainId > 0 && env.NEXT_PUBLIC_RPC_URL
  );
  const resolvedOtcProgram = (
    env.NEXT_PUBLIC_OTC_CONTRACT_ADDRESS || SOLANA_MAINNET_DEFAULTS.otcContractAddress
  ).trim();
  const resolvedSlotProgram = (
    env.NEXT_PUBLIC_SLOT_PAYMENT_CONTRACT_ADDRESS ||
    SOLANA_MAINNET_DEFAULTS.slotPaymentContractAddress
  ).trim();
  const resolvedTreasury = (
    env.PROTOCOL_TREASURY_ADDRESS || SOLANA_MAINNET_DEFAULTS.treasuryAddress
  ).trim();

  const otcContractConfigured = Boolean(
    isValidSolanaAddress(resolvedOtcProgram) &&
      resolvedOtcProgram !== "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" &&
      resolvedOtcProgram !== resolvedTreasury
  );
  const slotPaymentContractConfigured = Boolean(
    isValidSolanaAddress(resolvedSlotProgram) &&
      resolvedSlotProgram !== "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" &&
      resolvedSlotProgram !== resolvedTreasury &&
      isValidSolanaAddress(env.AGENT_SLOT_PAYMENT_TOKEN_ADDRESS)
  );
  const intpTokenConfigured = Boolean(env.NEXT_PUBLIC_INTP_TOKEN_ADDRESS && chainConfigured);
  const treasuryConfigured = Boolean(isValidSolanaAddress(resolvedTreasury));
  const openRouterConfigured = Boolean(
    env.AI_PROVIDER === "openrouter" && env.AI_API_KEY && env.AI_MODEL
  );
  const effectiveDataProvider =
    env.DATA_PROVIDER === "supabase" && supabaseConfigured ? "supabase" : "edge-sqlite";

  return {
    dataProvider: effectiveDataProvider,
    supabaseConfigured,
    aiProvider: openRouterConfigured ? "openrouter" : "deterministic",
    openRouterConfigured,
    chainConfigured,
    otcContractConfigured,
    slotPaymentContractConfigured,
    intpTokenConfigured,
    treasuryConfigured,
    isSimulationMode: false,
    chainId: chainConfigured ? parsedChainId : SOLANA_MAINNET_DEFAULTS.chainId,
    chainLabel: "Solana Mainnet (mainnet-beta)",
    explorerUrl: env.NEXT_PUBLIC_EXPLORER_URL || SOLANA_MAINNET_DEFAULTS.explorerUrl,
    otcContractAddress: resolvedOtcProgram,
    slotPaymentContractAddress: resolvedSlotProgram,
    protocolTreasuryAddress: resolvedTreasury,
  };
}
