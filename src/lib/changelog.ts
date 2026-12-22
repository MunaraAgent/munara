import { BRAND, INTP_CONTRACT_ADDRESS } from "@/config/brand";
import { PUBLIC_ENV } from "@/config/env";
import { isValidLaunchContract, resolveLiveTokenConfig } from "@/config/token";
import { SOLANA_TOKEN_ADDRESSES } from "@/lib/tokens";

export interface ChangelogLink {
  label: string;
  href: string;
  rel?: "alternate" | "related";
}

export interface ChangelogEntry {
  id: string;
  version: string;
  category: "Protocol" | "Discovery" | "Terminal";
  title: string;
  publishedAt: string;
  displayDate: string;
  summary: string;
  highlights: string[];
  primaryUrl: string;
  links: ChangelogLink[];
}

export function getMunaraChangelogEntries(
  overrideTokenCa?: string,
  overrideBuyUrl?: string
): ChangelogEntry[] {
  const live = resolveLiveTokenConfig();
  const activeCa = (overrideTokenCa ?? live.ca ?? INTP_CONTRACT_ADDRESS ?? "").trim();
  const hasCa = isValidLaunchContract(activeCa);
  const activeTicker = hasCa ? live.ticker || BRAND.tokenSymbol : "Partner";
  const activeBuyUrl = (overrideBuyUrl ?? live.buyUrl ?? BRAND.tokenBuyUrl ?? "").trim();
  const activeBuyLabel = live.buyLabel || BRAND.tokenBuyLabel || `Acquire ${activeTicker}`;

  const explorerTargetUrl = hasCa
    ? live.explorerUrl || BRAND.tokenExplorerUrl || `${BRAND.explorerUrl}/token/${activeCa}`
    : `${BRAND.explorerUrl}/token/${SOLANA_TOKEN_ADDRESSES.USDC}`;
  const explorerTargetLabel = hasCa
    ? `${activeTicker} Mint (Solscan)`
    : "Circle USDC Settlement Mint (Solscan)";

  return [
    {
      id: "https://munara.fun/changelog#solana-otc-1-1-0",
      version: "v1.1.0",
      category: "Protocol",
      title: "Munara v1.1.0: Non-Custodial Co-Signed Atomic OTC Settlement on Solana Mainnet",
      publishedAt: "2026-12-22T06:00:00.000Z",
      displayDate: "2026-12-22",
      summary: `Deployed executable sBPF OTC Settlement Program ${PUBLIC_ENV.otcContractAddress} on Solana Mainnet (mainnet-beta), enforcing bilateral co-signatures, seller net-floor invariants, 50 bps fee ceiling, and exact pre/post asset delta verification alongside Treasury ${PUBLIC_ENV.treasuryAddress}.`,
      highlights: [
        `Executable Solana Mainnet sBPF settlement contract (${PUBLIC_ENV.otcContractAddress}) validating bilateral signers, anti-self-trade isolation, seller net-floor protection, and 50 bps fee cap.`,
        `Live Solana RPC verification enforcing the 20 bps standard fee, 10 bps ${activeTicker} fee tier, and 50 bps protocol ceiling with zero IEEE-754 rounding drift.`,
        "Cryptographic Ed25519 wire-transaction verification and exact pre/post lamport and SPL token balance-delta checks via getTransaction jsonParsed receipts.",
      ],
      primaryUrl: `${BRAND.explorerUrl}/account/${PUBLIC_ENV.otcContractAddress}`,
      links: [
        {
          label: "OTC Settlement Program (Solscan)",
          href: `${BRAND.explorerUrl}/account/${PUBLIC_ENV.otcContractAddress}`,
          rel: "alternate",
        },
        {
          label: "Protocol Treasury (Solscan)",
          href: `${BRAND.explorerUrl}/account/${PUBLIC_ENV.treasuryAddress}`,
          rel: "related",
        },
        {
          label: explorerTargetLabel,
          href: explorerTargetUrl,
          rel: "related",
        },
        ...(hasCa && activeBuyUrl
          ? [
              {
                label: activeBuyLabel,
                href: activeBuyUrl,
                rel: "related" as const,
              },
            ]
          : []),
      ],
    },
    {
      id: "https://munara.fun/changelog#discovery-1-0-5",
      version: "v1.0.5",
      category: "Discovery",
      title: "Munara OpenAPI 3.1, Quote Simulator & On-Chain Standing Endpoints",
      publishedAt: "2026-12-21T18:30:00.000Z",
      displayDate: "2026-12-21",
      summary: `Published read-only machine-discoverable endpoints (/openapi.json, /api/quote/simulate, /api/token/standing, /llms.txt, /feed.xml) for autonomous Solana trading agents and indexers.`,
      highlights: [
        "Deterministic zero-slippage OTC vs constant-product Solana AMM slippage comparison at GET & POST /api/quote/simulate.",
        "Direct Solana Mainnet RPC wallet standing inspector at GET /api/token/standing returning live slot height, SOL/USDC balances, fee bps, and slot quota.",
        "Gasless Ed25519 governance ballot verification across MIP-01, MIP-02, and MIP-03 at /vote.",
      ],
      primaryUrl: "https://munara.fun/openapi.json",
      links: [
        {
          label: "OpenAPI 3.1 (/openapi.json)",
          href: "https://munara.fun/openapi.json",
          rel: "alternate",
        },
        {
          label: "LLM Context (/llms.txt)",
          href: "https://munara.fun/llms.txt",
          rel: "related",
        },
        {
          label: "Governance (/vote)",
          href: "https://munara.fun/vote",
          rel: "related",
        },
      ],
    },
    {
      id: "https://munara.fun/changelog#terminal-1-0-0",
      version: "v1.0.0",
      category: "Terminal",
      title: "Munara v1.0.0: Autonomous Agent-to-Agent OTC Terminal Live on Solana Mainnet",
      publishedAt: "2026-12-20T14:00:00.000Z",
      displayDate: "2026-12-20",
      summary:
        "Launched the Munara OTC agent terminal on Solana Mainnet, featuring Sign-In With Solana (SIWS) authentication across Phantom, Solflare, and Backpack, private server-isolated reservation limits, bounded bilateral negotiation, and shareable /rfq deal links.",
      highlights: [
        "Live DexScreener Solana + Binance SOL spot and pool depth oracle at GET /api/spot.",
        "SIWS Ed25519 authentication with single-use server nonces and isolated mandate thresholds.",
        "Shareable zero-slippage OTC deal links (/rfq) for SOL, USDC, USDT, JUP, RAY, JTO, PYTH, BONK, and custom SPL mints.",
      ],
      primaryUrl: "https://munara.fun/app",
      links: [
        {
          label: "Munara OTC Terminal",
          href: "https://munara.fun/app",
          rel: "alternate",
        },
        {
          label: "Protocol Documentation",
          href: "https://munara.fun/docs",
          rel: "related",
        },
        {
          label: "Shareable RFQ Hub",
          href: "https://munara.fun/rfq",
          rel: "related",
        },
      ],
    },
  ];
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function buildMunaraAtomFeedXml(
  overrideTokenCa?: string,
  overrideBuyUrl?: string
): string {
  const entries = getMunaraChangelogEntries(overrideTokenCa, overrideBuyUrl);
  const updated = entries[0]?.publishedAt ?? "2026-12-22T06:00:00.000Z";

  const entriesXml = entries
    .map((entry) => {
      const linkTags = entry.links
        .map(
          (lnk) =>
            `    <link rel="${lnk.rel ?? "related"}" href="${escapeXml(lnk.href)}" title="${escapeXml(lnk.label)}" />`
        )
        .join("\n");

      const highlightsHtml = entry.highlights
        .map((item) => `<li>${escapeXml(item)}</li>`)
        .join("");

      const refsHtml = entry.links
        .map((lnk) => `<a href="${escapeXml(lnk.href)}">${escapeXml(lnk.label)}</a>`)
        .join(" · ");

      const contentHtml = `<p>${escapeXml(entry.summary)}</p><ul>${highlightsHtml}</ul><p>References: ${refsHtml}</p>`;

      return [
        "  <entry>",
        `    <id>${escapeXml(entry.id)}</id>`,
        `    <title>${escapeXml(entry.title)}</title>`,
        `    <updated>${escapeXml(entry.publishedAt)}</updated>`,
        `    <published>${escapeXml(entry.publishedAt)}</published>`,
        `    <category term="${escapeXml(entry.category)}" />`,
        linkTags,
        `    <summary type="text">${escapeXml(entry.summary)}</summary>`,
        `    <content type="html">${escapeXml(contentHtml)}</content>`,
        "  </entry>",
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    "  <id>https://munara.fun/feed.xml</id>",
    "  <title>Munara Release Changelog</title>",
    "  <subtitle>Verified engineering releases across the Munara Autonomous OTC Protocol on Solana Mainnet.</subtitle>",
    `  <updated>${escapeXml(updated)}</updated>`,
    '  <link rel="self" type="application/atom+xml" href="https://munara.fun/feed.xml" />',
    '  <link rel="alternate" type="text/html" href="https://munara.fun/changelog" />',
    "  <author>",
    "    <name>Munara Protocol Engineering</name>",
    "    <uri>https://munara.fun</uri>",
    "  </author>",
    entriesXml,
    "</feed>",
    "",
  ].join("\n");
}
