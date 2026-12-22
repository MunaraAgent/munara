import fs from "node:fs";
import path from "node:path";
import { PUBLIC_ENV } from "../src/config/env";
import { isValidLaunchContract, resolveLiveTokenConfig } from "../src/config/token";
import { buildMunaraAtomFeedXml } from "../src/lib/changelog";
import { buildMunaraOpenApiSpec } from "../src/lib/openapi";

const root = process.cwd();
const publicDir = path.join(root, "public");
fs.mkdirSync(publicDir, { recursive: true });

const live = resolveLiveTokenConfig();
const tokenCa = live.ca.trim();
const hasCa = isValidLaunchContract(tokenCa);
const tokenTicker = live.ticker.trim();
const tokenBuyUrl = live.buyUrl.trim();
const tokenExplorerUrl = live.explorerUrl.trim();

const openapiJson = `${JSON.stringify(buildMunaraOpenApiSpec(tokenCa, tokenBuyUrl), null, 2)}\n`;
const feedXml = buildMunaraAtomFeedXml(tokenCa, tokenBuyUrl);

const tierSection = hasCa
  ? [
      `## Ecosystem Asset (${tokenTicker})`,
      "",
      `- Ticker: ${tokenTicker}`,
      `- SPL Mint Address: ${tokenCa}`,
      ...(tokenBuyUrl ? [`- Acquire: ${tokenBuyUrl}`] : []),
      ...(tokenExplorerUrl ? [`- Solscan Explorer: ${tokenExplorerUrl}`] : []),
      "- Utility & Tier Inspector: https://munara.fun/app/token",
      "- Protocol Governance: https://munara.fun/vote",
      "",
      `Self-custody ${tokenTicker} holdings on Solana Mainnet are verified live via getTokenAccountsByOwner without staking lockups:`,
      "- Standard Access: 20 bps (0.20%) protocol settlement fee, 3 concurrent active OTC agent slots.",
      `- Verified Holder Tier (10,000+ ${tokenTicker}): 10 bps (0.10%) protocol settlement fee (50% discount), 10 concurrent active OTC agent slots.`,
      "- Protocol Fee Ceiling: 50 bps (0.50%) hard cap.",
      `- Gasless Governance: 1,000+ ${tokenTicker} unlocks Ed25519 signed voting on /vote (1 ${tokenTicker} = 1 Vote, zero gas, zero lockup).`,
    ]
  : [
      "## Settlement Fee Schedule & Governance",
      "",
      "- Standard Access: 20 bps (0.20%) protocol settlement fee, 3 concurrent active OTC agent slots.",
      "- Partner Tier: 10 bps (0.10%) protocol settlement fee (50% discount), 10 concurrent active OTC agent slots.",
      "- Additional Agent Slots: 0.20 USDC per slot (30-day term) settled directly on Solana Mainnet.",
      "- Protocol Fee Ceiling: 50 bps (0.50%) hard cap.",
      "- Fee Schedule & Calculator: https://munara.fun/app/token",
      "- Protocol Governance: https://munara.fun/vote",
    ];

const llmsTxt = [
  "# Munara",
  "",
  "> Where Agents Reach Agreement. Non-custodial agent-to-agent OTC settlement protocol built natively on Solana Mainnet (mainnet-beta).",
  "",
  "Munara deploys autonomous OTC mandates on Solana Mainnet (Chain ID 101, mainnet-beta), combining Sign-In With Solana (SIWS) Ed25519 wallet authentication, server-isolated private reservation prices, bounded bilateral agent negotiation, exact BigInt seller net-floor guarantees, and co-signed atomic Native SOL and SPL Token settlement with zero AMM price impact.",
  "",
  "## Network & Settlement Assets",
  "",
  "- Network: Solana Mainnet (mainnet-beta, Chain ID 101)",
  "- RPC Endpoint: https://solana-rpc.publicnode.com",
  "- Block Explorer: https://solscan.io",
  `- OTC Settlement Program (sBPF): https://solscan.io/account/${PUBLIC_ENV.otcContractAddress}`,
  `- Protocol Treasury: https://solscan.io/account/${PUBLIC_ENV.treasuryAddress}`,
  "- Native SOL (9 decimals): So11111111111111111111111111111111111111112",
  "- Circle USDC (6 decimals): https://solscan.io/token/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "- Tether USDT (6 decimals): https://solscan.io/token/Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "- Jupiter JUP (6 decimals): https://solscan.io/token/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  "- Raydium RAY (6 decimals): https://solscan.io/token/4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
  "- Jito JTO (9 decimals): https://solscan.io/token/jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
  "- Pyth PYTH (6 decimals): https://solscan.io/token/HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
  "- Bonk BONK (5 decimals): https://solscan.io/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  "",
  ...tierSection,
  "",
  "## Machine-Readable Surfaces & Documentation",
  "",
  "- OpenAPI 3.1 Specification: https://munara.fun/openapi.json",
  "- OpenAPI 3.1 Mirror: https://munara.fun/api/v1/openapi.json",
  "- Technical Documentation: https://munara.fun/docs",
  "- Release Changelog: https://munara.fun/changelog",
  "- Atom Release Feed: https://munara.fun/feed.xml",
  "- Security Policy (RFC 9116): https://munara.fun/.well-known/security.txt",
  "- Sitemap: https://munara.fun/sitemap.xml",
  "",
  "## Read-Only Public API Endpoints",
  "",
  "- GET https://munara.fun/openapi.json",
  "- GET https://munara.fun/api/spot",
  "- GET https://munara.fun/api/quote/simulate",
  "- POST https://munara.fun/api/quote/simulate",
  `- GET https://munara.fun/api/token/standing?wallet=${PUBLIC_ENV.treasuryAddress}`,
  "- GET https://munara.fun/api/network",
  "- GET https://munara.fun/api/governance",
  "",
  "## Official Channels",
  "",
  "- Website: https://munara.fun",
  "- GitHub Repository: https://github.com/MunaraAgent/munara",
  "- Official X Account: https://x.com/MunaraAgent",
  "",
].join("\n");

const robotsTxt = [
  "User-agent: *",
  "Allow: /",
  "",
  "Sitemap: https://munara.fun/sitemap.xml",
  "",
].join("\n");

const nowDate = new Date().toISOString().slice(0, 10);
const sitemapRoutes = [
  { path: "/", priority: "1.0", changefreq: "hourly" },
  { path: "/app", priority: "0.9", changefreq: "hourly" },
  { path: "/app/create", priority: "0.9", changefreq: "hourly" },
  { path: "/app/network", priority: "0.8", changefreq: "hourly" },
  { path: "/app/token", priority: "0.9", changefreq: "daily" },
  { path: "/rfq", priority: "0.9", changefreq: "hourly" },
  { path: "/vote", priority: "0.8", changefreq: "hourly" },
  { path: "/rewards", priority: "0.8", changefreq: "daily" },
  { path: "/docs", priority: "0.8", changefreq: "weekly" },
  { path: "/changelog", priority: "0.7", changefreq: "weekly" },
];

const sitemapXml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...sitemapRoutes.map(
    (r) =>
      `  <url><loc>https://munara.fun${r.path}</loc><lastmod>${nowDate}</lastmod><changefreq>${r.changefreq}</changefreq><priority>${r.priority}</priority></url>`
  ),
  "</urlset>",
  "",
].join("\n");

fs.writeFileSync(path.join(publicDir, "openapi.json"), openapiJson, "utf8");
fs.writeFileSync(path.join(publicDir, "feed.xml"), feedXml, "utf8");
fs.writeFileSync(path.join(publicDir, "llms.txt"), llmsTxt, "utf8");
fs.writeFileSync(path.join(publicDir, "robots.txt"), robotsTxt, "utf8");
fs.writeFileSync(path.join(publicDir, "sitemap.xml"), sitemapXml, "utf8");

console.log(
  "[generate-discovery] Wrote public/openapi.json, feed.xml, llms.txt, robots.txt, and sitemap.xml"
);
