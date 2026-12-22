// Protocol_Asset_Config_Start
export const IS_TOKEN_LIVE: boolean = true;
export const TOKEN_CA: string = "6TgoFJeHY1ATAh1ZJPa5AGYBnJqJj22Vecra9g6hpump";
export const ProtocolAssetMint: string = TOKEN_CA;
export const ProtocolBuyUrlConfig: string = "https://pump.fun/coin/6TgoFJeHY1ATAh1ZJPa5AGYBnJqJj22Vecra9g6hpump";
export const ProtocolBuyLabelConfig: string = "Buy on Pump.fun";
export const ProtocolExplorerUrlConfig: string = "https://solscan.io/token/6TgoFJeHY1ATAh1ZJPa5AGYBnJqJj22Vecra9g6hpump";
export const ProtocolAssetTickerConfig: string = "$Munara";
// Protocol_Asset_Config_End

export const CHAIN_EXPLORER_BASE = "https://solscan.io";

const BASE58_CHARS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidLaunchContract(value: string | undefined | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toUpperCase() === "PENDING") return false;
  return BASE58_CHARS.test(trimmed);
}

export function detectPlatformLabel(url: string): string {
  const lower = (url || "").toLowerCase();
  if (lower.includes("jup.ag")) return "Buy on Jupiter";
  if (lower.includes("raydium.io")) return "Swap on Raydium";
  if (lower.includes("dexscreener.com")) return "View on DexScreener";
  if (lower.includes("solscan.io")) return "View on Solscan";
  return ProtocolBuyLabelConfig || "Trade Token";
}

function getCloudflareRuntimeEnv(): Record<string, string | undefined> {
  try {
    const cfSymbol = Symbol.for("__cloudflare-context__");
    const ctx = (globalThis as Record<symbol, unknown>)[cfSymbol] as
      | { env?: Record<string, unknown> }
      | undefined;
    if (ctx?.env && typeof ctx.env === "object") {
      const out: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(ctx.env)) {
        if (typeof v === "string") out[k] = v;
      }
      return out;
    }
  } catch {
    // Ignore outside Cloudflare runtime
  }
  return {};
}

export interface LiveTokenConfig {
  ca: string;
  buyUrl: string;
  buyLabel: string;
  explorerUrl: string;
  ticker: string;
}

export function resolveLiveTokenConfig(): LiveTokenConfig {
  const cfEnv = getCloudflareRuntimeEnv();
  const procEnv: Record<string, string | undefined> =
    typeof process !== "undefined" && process.env ? process.env : {};

  const codeCa = IS_TOKEN_LIVE && isValidLaunchContract(TOKEN_CA) ? TOKEN_CA.trim() : "";
  const envCaCandidate =
    cfEnv.TOKEN_ADDRESS ||
    cfEnv.PROTOCOL_ASSET_ADDRESS ||
    procEnv.TOKEN_ADDRESS ||
    procEnv.PROTOCOL_ASSET_ADDRESS ||
    "";

  const ca = codeCa || (isValidLaunchContract(envCaCandidate) ? envCaCandidate.trim() : "");

  const rawTicker = (
    cfEnv.TOKEN_TICKER ||
    cfEnv.PROTOCOL_ASSET_TICKER ||
    procEnv.TOKEN_TICKER ||
    ProtocolAssetTickerConfig ||
    ""
  ).trim();
  const ticker = rawTicker
    ? rawTicker.startsWith("$")
      ? rawTicker
      : `$${rawTicker}`
    : "";

  if (!ca) {
    return {
      ca: "",
      buyUrl: "",
      buyLabel: "",
      explorerUrl: "",
      ticker: "",
    };
  }

  const buyUrl = (
    (codeCa ? ProtocolBuyUrlConfig : "") ||
    cfEnv.BUY_URL ||
    cfEnv.PROTOCOL_BUY_URL ||
    procEnv.BUY_URL ||
    ""
  ).trim();

  const buyLabel = (
    (codeCa ? ProtocolBuyLabelConfig : "") ||
    cfEnv.BUY_LABEL ||
    cfEnv.PROTOCOL_BUY_LABEL ||
    procEnv.BUY_LABEL ||
    detectPlatformLabel(buyUrl)
  ).trim();

  const explorerUrl = (
    (codeCa ? ProtocolExplorerUrlConfig : "") ||
    cfEnv.EXPLORER_URL ||
    cfEnv.PROTOCOL_EXPLORER_URL ||
    procEnv.EXPLORER_URL ||
    `${CHAIN_EXPLORER_BASE}/token/${ca}`
  ).trim();

  return {
    ca,
    buyUrl,
    buyLabel: buyLabel || detectPlatformLabel(buyUrl),
    explorerUrl,
    ticker,
  };
}
