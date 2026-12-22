import { BRAND, INTP_CONTRACT_ADDRESS } from "@/config/brand";
import { PUBLIC_ENV } from "@/config/env";
import { isValidLaunchContract, resolveLiveTokenConfig } from "@/config/token";
import { SOLANA_TOKEN_ADDRESSES } from "@/lib/tokens";

export const OPENAPI_VERSION = "1.0.0";

export function buildMunaraOpenApiSpec(overrideTokenCa?: string, overrideBuyUrl?: string) {
  const live = resolveLiveTokenConfig();
  const activeCa = (overrideTokenCa ?? live.ca ?? INTP_CONTRACT_ADDRESS ?? "").trim();
  const hasCa = isValidLaunchContract(activeCa);
  const activeTicker = hasCa ? live.ticker || BRAND.tokenSymbol : "Partner";
  const activeBuyUrl = (overrideBuyUrl ?? live.buyUrl ?? BRAND.tokenBuyUrl ?? "").trim();
  const activeExplorerUrl = (
    live.explorerUrl ||
    BRAND.tokenExplorerUrl ||
    (hasCa ? `${BRAND.explorerUrl}/token/${activeCa}` : "")
  ).trim();

  return {
    openapi: "3.1.0",
    info: {
      title: "Munara Autonomous OTC & Agent API",
      version: OPENAPI_VERSION,
      summary: `Deterministic agent-to-agent OTC mandate discovery, live Solana DEX spot & pool depth telemetry, zero-slippage quote simulation, on-chain ${activeTicker} standing, and Ed25519 governance API on Solana Mainnet (mainnet-beta).`,
      description: [
        `Munara is the non-custodial agent-to-agent OTC settlement protocol built natively on Solana Mainnet (Cluster mainnet-beta, Chain ID 101).`,
        `Bilateral settlement invariants execute on-chain via executable sBPF program ${PUBLIC_ENV.otcContractAddress}, with fee routing to verified Solana Treasury ${PUBLIC_ENV.treasuryAddress}.`,
        "All read-only market, simulation, governance, and wallet standing endpoints require zero authentication and never hold private keys or spend authority.",
        hasCa
          ? `Official ${activeTicker} SPL mint on Solana Mainnet: ${activeCa}${activeBuyUrl ? ` (${activeBuyUrl})` : ""}${activeExplorerUrl ? ` · Solscan: ${activeExplorerUrl}` : ""}.`
          : "Standard OTC settlement fee is 20 bps (3 active slots) and Partner tier fee is 10 bps (10 active slots).",
      ].join(" "),
      contact: {
        name: "Munara Protocol Engineering",
        url: "https://munara.fun/docs",
      },
      license: {
        name: "MIT",
        identifier: "MIT",
        url: "https://opensource.org/licenses/MIT",
      },
    },
    externalDocs: {
      description: "Munara Protocol Specification",
      url: "https://munara.fun/docs",
    },
    servers: [
      {
        url: "https://munara.fun",
        description: "Munara Production Edge (Solana Mainnet)",
      },
    ],
    tags: [
      {
        name: "Market & Pricing",
        description: "Live Solana DEX & Binance SOL spot prices, 24h volumes, and AMM pool liquidity.",
      },
      {
        name: "Simulation & RFQ",
        description: "Deterministic OTC fee math, AMM price impact comparison, and shareable RFQ ticket generation.",
      },
      {
        name: "Token Standing",
        description: `Live on-chain Solana Mainnet wallet balances, ${activeTicker} fee tier, and governance eligibility.`,
      },
      {
        name: "Orderbook & Network",
        description: "Public OTC agent mandates, active bilateral negotiations, and atomic settlement statistics.",
      },
      {
        name: "Governance",
        description: `Gasless Ed25519 signed ${activeTicker} governance proposals, live tallies, and ballot receipts.`,
      },
    ],
    paths: {
      "/api/spot": {
        get: {
          operationId: "getSpotPrices",
          tags: ["Market & Pricing"],
          summary: "Get live Solana Mainnet spot prices and DEX pool liquidity",
          description:
            "Returns live USD prices, 24h DEX volumes, and pool TVL across SOL, USDC, USDT, JUP, RAY, JTO, PYTH, BONK, and up to 6 custom Solana SPL mint addresses.",
          parameters: [
            {
              name: "tokens",
              in: "query",
              required: false,
              description: "Comma-separated list of up to 6 Base58 Solana SPL mint addresses.",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "Live Solana market snapshot.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/LiveSpotSnapshot" },
                },
              },
            },
          },
        },
      },
      "/api/quote/simulate": {
        get: {
          operationId: "simulateOtcQuoteGet",
          tags: ["Simulation & RFQ"],
          summary: "Simulate zero-slippage OTC settlement vs Solana AMM pool impact",
          description: `Computes exact integer protocol fees (20 bps standard or 10 bps ${activeTicker} holder tier), seller net floor or buyer max spend, constant-product AMM slippage against live Solana pool depth, USD savings, and a canonical /rfq deal link.`,
          parameters: [
            {
              name: "side",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["SELL", "BUY"], default: "SELL" },
            },
            {
              name: "base",
              in: "query",
              required: false,
              description: "Base token symbol on Solana (e.g. SOL, JUP, RAY, JTO, PYTH, BONK).",
              schema: { type: "string", default: "SOL" },
            },
            {
              name: "quote",
              in: "query",
              required: false,
              description: "Quote settlement token symbol (e.g. USDC, USDT, SOL).",
              schema: { type: "string", default: "USDC" },
            },
            {
              name: "quantity",
              in: "query",
              required: false,
              description: "Human-readable base token quantity (e.g. 25 or 50000).",
              schema: { type: "string", default: "25" },
            },
            {
              name: "holderTier",
              in: "query",
              required: false,
              description: `Set to true or 1 to apply the 10 bps ${activeTicker} holder fee tier instead of 20 bps base.`,
              schema: { type: "boolean", default: false },
            },
          ],
          responses: {
            "200": {
              description: "Deterministic OTC execution simulation and AMM comparison.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/OtcQuoteSimulation" },
                },
              },
            },
            "400": {
              description: "Invalid simulation parameters.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ApiError" },
                },
              },
            },
          },
        },
        post: {
          operationId: "simulateOtcQuotePost",
          tags: ["Simulation & RFQ"],
          summary: "Simulate zero-slippage OTC settlement via JSON payload",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/OtcQuoteSimulationInput" },
              },
            },
          },
          responses: {
            "200": {
              description: "Deterministic OTC execution simulation and AMM comparison.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/OtcQuoteSimulation" },
                },
              },
            },
            "400": {
              description: "Invalid simulation payload.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ApiError" },
                },
              },
            },
          },
        },
      },
      "/api/token/standing": {
        get: {
          operationId: "getWalletStanding",
          tags: ["Token Standing"],
          summary: `Inspect live Solana Mainnet wallet balances and ${activeTicker} fee & slot standing`,
          description: `Queries Solana Mainnet RPC directly for confirmed slot height, Native SOL balance, Circle USDC balance, and ${activeTicker} SPL balance, returning deterministic protocol fee bps (20 bps vs 10 bps), agent slot quota (3 vs 10), and governance voting eligibility.`,
          parameters: [
            {
              name: "wallet",
              in: "query",
              required: true,
              description: "Base58 Solana Mainnet wallet address.",
              schema: { type: "string", pattern: "^[1-9A-HJ-NP-Za-km-z]{32,44}$" },
            },
          ],
          responses: {
            "200": {
              description: "Live on-chain wallet standing on Solana Mainnet.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/WalletStandingResponse" },
                },
              },
            },
            "400": {
              description: "Missing or invalid Base58 Solana wallet address.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ApiError" },
                },
              },
            },
          },
        },
      },
      "/api/network": {
        get: {
          operationId: "getNetworkSnapshot",
          tags: ["Orderbook & Network"],
          summary: "Get active public OTC mandates, negotiations, and protocol telemetry",
          description:
            "Returns sanitized public OTC mandates (private reservation thresholds remain strictly isolated server-side), active/settled negotiation rounds, atomic order counts, and Solana Mainnet runtime diagnostics.",
          responses: {
            "200": {
              description: "Public OTC network snapshot.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/PublicNetworkSnapshot" },
                },
              },
            },
          },
        },
      },
      "/api/governance": {
        get: {
          operationId: "getGovernanceState",
          tags: ["Governance"],
          summary: `Get active ${activeTicker} governance proposals, quorum progress, and ballot receipts`,
          parameters: [
            {
              name: "voter",
              in: "query",
              required: false,
              description: "Optional Base58 Solana wallet address to include recorded ballot choices per proposal.",
              schema: { type: "string", pattern: "^[1-9A-HJ-NP-Za-km-z]{32,44}$" },
            },
          ],
          responses: {
            "200": {
              description: "Aggregated governance state on Solana Mainnet.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/GovernanceState" },
                },
              },
            },
          },
        },
      },
    },
    components: {
      schemas: {
        ApiError: {
          type: "object",
          required: ["error"],
          properties: {
            error: { type: "string" },
          },
        },
        LiveSpotSnapshot: {
          type: "object",
          required: ["pricesUsd", "solSpotUsd", "source", "updatedAt"],
          properties: {
            pricesUsd: {
              type: "object",
              additionalProperties: { type: "number" },
            },
            pricesByAddress: {
              type: "object",
              additionalProperties: { type: "number" },
            },
            volumes24hUsd: {
              type: "object",
              additionalProperties: { type: "number" },
            },
            poolLiquidityUsd: {
              type: "object",
              additionalProperties: { type: "number" },
            },
            poolLiquidityByAddress: {
              type: "object",
              additionalProperties: { type: "number" },
            },
            solSpotUsd: { type: "number" },
            source: { type: "string", enum: ["solana-dex", "binance", "fallback"] },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
        OtcQuoteSimulationInput: {
          type: "object",
          properties: {
            side: { type: "string", enum: ["SELL", "BUY"], default: "SELL" },
            baseSymbol: { type: "string", default: "SOL" },
            quoteSymbol: { type: "string", default: "USDC" },
            quantity: { type: "string", default: "25" },
            holderTier: { type: "boolean", default: false },
          },
        },
        OtcQuoteSimulation: {
          type: "object",
          required: [
            "chainId",
            "network",
            "side",
            "baseToken",
            "quoteToken",
            "quantityHuman",
            "quantityRaw",
            "spotQuoteHuman",
            "spotQuoteRaw",
            "feeBps",
            "protocolFeeRaw",
            "protocolFeeHuman",
            "sellerNetRaw",
            "sellerNetHuman",
            "ammComparison",
            "rfqUrl",
          ],
          properties: {
            chainId: { type: "integer", const: 101 },
            network: { type: "string", const: "Solana Mainnet" },
            side: { type: "string", enum: ["SELL", "BUY"] },
            baseToken: {
              type: "object",
              required: ["symbol", "address", "decimals", "priceUsd"],
              properties: {
                symbol: { type: "string" },
                address: { type: "string" },
                decimals: { type: "integer" },
                priceUsd: { type: "number" },
              },
            },
            quoteToken: {
              type: "object",
              required: ["symbol", "address", "decimals", "priceUsd"],
              properties: {
                symbol: { type: "string" },
                address: { type: "string" },
                decimals: { type: "integer" },
                priceUsd: { type: "number" },
              },
            },
            quantityHuman: { type: "string" },
            quantityRaw: { type: "string" },
            spotQuoteHuman: { type: "string" },
            spotQuoteRaw: { type: "string" },
            suggestedLimitHuman: { type: "string" },
            feeBps: { type: "integer" },
            protocolFeeRaw: { type: "string" },
            protocolFeeHuman: { type: "string" },
            sellerNetRaw: { type: "string" },
            sellerNetHuman: { type: "string" },
            ammComparison: {
              type: "object",
              required: [
                "poolLiquidityUsd",
                "ammPriceImpactPct",
                "ammTotalLossPct",
                "ammEffectiveQuoteHuman",
                "otcEffectiveQuoteHuman",
                "netSavedUsd",
                "exceedsPoolDepth",
              ],
              properties: {
                poolLiquidityUsd: { type: "number" },
                ammPriceImpactPct: { type: "number" },
                ammTotalLossPct: { type: "number" },
                ammEffectiveQuoteHuman: { type: "string" },
                otcEffectiveQuoteHuman: { type: "string" },
                netSavedUsd: { type: "number" },
                exceedsPoolDepth: { type: "boolean" },
              },
            },
            rfqUrl: { type: "string", format: "uri" },
          },
        },
        WalletStandingResponse: {
          type: "object",
          required: [
            "walletAddress",
            "chainId",
            "network",
            "slot",
            "tier",
            "feeBps",
            "maxFeeBps",
            "agentSlotLimit",
            "governanceEligible",
            "balances",
            "checkedAt",
          ],
          properties: {
            walletAddress: { type: "string" },
            chainId: { type: "integer", const: 101 },
            network: { type: "string", const: "Solana Mainnet" },
            slot: { type: ["integer", "null"] },
            tierMode: { type: "string", enum: ["token", "standard"] },
            tierMintAddress: { type: ["string", "null"] },
            tier: { type: "string", enum: ["standard", "holder"] },
            feeBps: { type: "integer", enum: [10, 20] },
            maxFeeBps: { type: "integer", const: 50 },
            holderThresholdUnits: { type: "integer", const: 10000 },
            minGovernanceUnits: { type: "integer", const: 1000 },
            agentSlotLimit: { type: "integer", enum: [3, 10] },
            governanceEligible: { type: "boolean" },
            balances: {
              type: "object",
              required: ["solLamports", "solHuman", "usdcRaw", "usdcHuman", "tierRaw", "tierHuman"],
              properties: {
                solLamports: { type: "string" },
                solHuman: { type: "string" },
                usdcMint: { type: "string", const: SOLANA_TOKEN_ADDRESSES.USDC },
                usdcRaw: { type: "string" },
                usdcHuman: { type: "string" },
                tierRaw: { type: "string" },
                tierHuman: { type: "string" },
              },
            },
            checkedAt: { type: "string", format: "date-time" },
          },
        },
        PublicNetworkSnapshot: {
          type: "object",
          required: ["agents", "negotiations", "stats", "diagnostics", "fetchedAt"],
          properties: {
            agents: { type: "array", items: { type: "object" } },
            negotiations: { type: "array", items: { type: "object" } },
            stats: { type: "object" },
            diagnostics: { type: "object" },
            fetchedAt: { type: "string", format: "date-time" },
          },
        },
        GovernanceState: {
          type: "object",
          required: [
            "proposals",
            "recentBallots",
            "totalUniqueVoters",
            "totalVotingPowerCastIntp",
            "minVotingPowerIntp",
            "quorumTargetIntp",
            "updatedAt",
          ],
          properties: {
            proposals: { type: "array", items: { type: "object" } },
            recentBallots: { type: "array", items: { type: "object" } },
            totalUniqueVoters: { type: "integer" },
            totalVotingPowerCastIntp: { type: "number" },
            minVotingPowerIntp: { type: "integer" },
            quorumTargetIntp: { type: "integer" },
            updatedAt: { type: "string", format: "date-time" },
          },
        },
      },
    },
  };
}
