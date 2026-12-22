"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { BRAND } from "@/config/brand";
import { PUBLIC_ENV } from "@/config/env";
import { SiteHeader, XIcon } from "@/components/layout/SiteHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import {
  MandateSideBadge,
  ProtocolLiquidityBadge,
  isProtocolLiquidityAgentName,
} from "@/components/terminal/TerminalPrimitives";
import { SOLANA_TOKEN_PRESETS, shortenAddress } from "@/lib/tokens";
import {
  DEFAULT_POOL_LIQUIDITY_USD,
  DEFAULT_TOKEN_SPOT_USD,
  computeAmmSlippageComparison,
  computeSuggestedLimitQuote,
  fetchLiveSpotPricesUsd,
  getDefaultQuantityForAsset,
  getQuickAmountsForAsset,
} from "@/lib/spotPricing";
import {
  buildCounterCreateHref,
  buildRfqSharePath,
  buildRfqShareUrl,
  buildRfqTicketFromAgent,
  buildRfqXIntentUrl,
  formatHumanQuantityDisplay,
  parseRfqTicketFromSearchParams,
  type RfqTicketPayload,
} from "@/lib/rfqLinks";
import type { AgentSide, PublicAgentView } from "@/lib/types";

const TREASURY_SOLANA_ADDRESS = PUBLIC_ENV.treasuryAddress;
const SOLSCAN_TREASURY_URL = `https://solscan.io/account/${TREASURY_SOLANA_ADDRESS}`;

interface QuickPreset {
  label: string;
  side: AgentSide;
  baseSymbol: string;
  quoteSymbol: string;
  qty: string;
}

const QUICK_TICKET_PRESETS: readonly QuickPreset[] = [
  {
    label: "Sell 25 SOL for USDC",
    side: "SELL",
    baseSymbol: "SOL",
    quoteSymbol: "USDC",
    qty: "25",
  },
  {
    label: "Buy 50,000 JUP with USDC",
    side: "BUY",
    baseSymbol: "JUP",
    quoteSymbol: "USDC",
    qty: "50000",
  },
  {
    label: "Sell 5,000 RAY for USDC",
    side: "SELL",
    baseSymbol: "RAY",
    quoteSymbol: "USDC",
    qty: "5000",
  },
  {
    label: "Buy 500M BONK with SOL",
    side: "BUY",
    baseSymbol: "BONK",
    quoteSymbol: "SOL",
    qty: "500000000",
  },
];

function findPresetIndexBySymbol(sym: string, fallbackIdx: number): number {
  const idx = SOLANA_TOKEN_PRESETS.findIndex(
    (t) => t.symbol.toUpperCase() === sym.toUpperCase()
  );
  return idx >= 0 ? idx : fallbackIdx;
}

function RfqWorkspaceInner() {
  const searchParams = useSearchParams();
  const sharedTicketFromUrl = useMemo(
    () => parseRfqTicketFromSearchParams(searchParams),
    [searchParams]
  );

  const defaultBaseIdx = findPresetIndexBySymbol("SOL", 0);
  const defaultQuoteIdx = findPresetIndexBySymbol("USDC", 1);

  const [side, setSide] = useState<AgentSide>(sharedTicketFromUrl?.side ?? "SELL");
  const [baseIdx, setBaseIdx] = useState<number>(() =>
    sharedTicketFromUrl
      ? findPresetIndexBySymbol(sharedTicketFromUrl.baseTokenSymbol, defaultBaseIdx)
      : defaultBaseIdx
  );
  const [quoteIdx, setQuoteIdx] = useState<number>(() =>
    sharedTicketFromUrl
      ? findPresetIndexBySymbol(sharedTicketFromUrl.quoteTokenSymbol, defaultQuoteIdx)
      : defaultQuoteIdx
  );
  const [quantityHuman, setQuantityHuman] = useState<string>(
    sharedTicketFromUrl?.quantityHuman ?? "25"
  );
  const [holderFeePreview, setHolderFeePreview] = useState<boolean>(true);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCardId, setCopiedCardId] = useState<string | null>(null);

  const [spotPrices, setSpotPrices] =
    useState<Record<string, number>>(DEFAULT_TOKEN_SPOT_USD);
  const [spotByAddress, setSpotByAddress] = useState<Record<string, number>>({});
  const [poolLiquidity, setPoolLiquidity] =
    useState<Record<string, number>>(DEFAULT_POOL_LIQUIDITY_USD);
  const [poolLiquidityByAddr, setPoolLiquidityByAddr] = useState<Record<string, number>>({});
  const [liveAgents, setLiveAgents] = useState<PublicAgentView[]>([]);
  const [loadingNetwork, setLoadingNetwork] = useState<boolean>(true);

  useEffect(() => {
    if (!sharedTicketFromUrl) return;
    setSide(sharedTicketFromUrl.side);
    setBaseIdx(
      findPresetIndexBySymbol(sharedTicketFromUrl.baseTokenSymbol, defaultBaseIdx)
    );
    setQuoteIdx(
      findPresetIndexBySymbol(sharedTicketFromUrl.quoteTokenSymbol, defaultQuoteIdx)
    );
    setQuantityHuman(sharedTicketFromUrl.quantityHuman);
  }, [sharedTicketFromUrl, defaultBaseIdx, defaultQuoteIdx]);

  useEffect(() => {
    fetchLiveSpotPricesUsd()
      .then((snap) => {
        setSpotPrices(snap.pricesUsd);
        if (snap.pricesByAddress) setSpotByAddress(snap.pricesByAddress);
        if (snap.poolLiquidityUsd) setPoolLiquidity(snap.poolLiquidityUsd);
        if (snap.poolLiquidityByAddress) setPoolLiquidityByAddr(snap.poolLiquidityByAddress);
      })
      .catch(() => {});

    fetch("/api/network", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        const list = ((d.agents ?? []) as PublicAgentView[]).filter(
          (a) => a.status === "Active" || a.status === "Matching"
        );
        setLiveAgents(list);
      })
      .catch(() => {})
      .finally(() => setLoadingNetwork(false));
  }, []);

  const matchedLiveAgent = useMemo(() => {
    if (!sharedTicketFromUrl?.id) return null;
    return liveAgents.find((a) => a.id === sharedTicketFromUrl.id) ?? null;
  }, [sharedTicketFromUrl?.id, liveAgents]);

  const activeTicket: RfqTicketPayload = useMemo(() => {
    if (matchedLiveAgent) {
      return buildRfqTicketFromAgent(matchedLiveAgent);
    }
    if (sharedTicketFromUrl) {
      return sharedTicketFromUrl;
    }
    const baseToken = SOLANA_TOKEN_PRESETS[baseIdx] ?? SOLANA_TOKEN_PRESETS[0];
    const quoteToken = SOLANA_TOKEN_PRESETS[quoteIdx] ?? SOLANA_TOKEN_PRESETS[1];
    return {
      side,
      baseTokenAddress: baseToken.address,
      baseTokenSymbol: baseToken.symbol,
      baseTokenDecimals: baseToken.decimals,
      quoteTokenAddress: quoteToken.address,
      quoteTokenSymbol: quoteToken.symbol,
      quoteTokenDecimals: quoteToken.decimals,
      quantityHuman: quantityHuman || "1",
    };
  }, [matchedLiveAgent, sharedTicketFromUrl, side, baseIdx, quoteIdx, quantityHuman]);

  // Also allow editing composer ticket directly even when opened without URL params
  const composerTicket: RfqTicketPayload = useMemo(() => {
    const baseToken = SOLANA_TOKEN_PRESETS[baseIdx] ?? SOLANA_TOKEN_PRESETS[0];
    const quoteToken = SOLANA_TOKEN_PRESETS[quoteIdx] ?? SOLANA_TOKEN_PRESETS[1];
    return {
      side,
      baseTokenAddress: baseToken.address,
      baseTokenSymbol: baseToken.symbol,
      baseTokenDecimals: baseToken.decimals,
      quoteTokenAddress: quoteToken.address,
      quoteTokenSymbol: quoteToken.symbol,
      quoteTokenDecimals: quoteToken.decimals,
      quantityHuman: quantityHuman || "1",
    };
  }, [side, baseIdx, quoteIdx, quantityHuman]);

  const displayedTicket = sharedTicketFromUrl ? activeTicket : composerTicket;
  const effectiveFeeBps = holderFeePreview ? 10 : 20;

  const spotQuoteEstimate = useMemo(
    () =>
      computeSuggestedLimitQuote({
        side: displayedTicket.side,
        quantityHuman: displayedTicket.quantityHuman,
        baseSymbol: displayedTicket.baseTokenSymbol,
        quoteSymbol: displayedTicket.quoteTokenSymbol,
        quoteDecimals: displayedTicket.quoteTokenDecimals,
        baseAddress: displayedTicket.baseTokenAddress,
        quoteAddress: displayedTicket.quoteTokenAddress,
        pricesUsd: spotPrices,
        pricesByAddress: spotByAddress,
      }),
    [displayedTicket, spotPrices, spotByAddress]
  );

  const ammSavings = useMemo(
    () =>
      computeAmmSlippageComparison({
        side: displayedTicket.side,
        quantityHuman: displayedTicket.quantityHuman,
        baseSymbol: displayedTicket.baseTokenSymbol,
        quoteSymbol: displayedTicket.quoteTokenSymbol,
        quoteDecimals: displayedTicket.quoteTokenDecimals,
        feeBps: effectiveFeeBps,
        baseAddress: displayedTicket.baseTokenAddress,
        quoteAddress: displayedTicket.quoteTokenAddress,
        pricesUsd: spotPrices,
        pricesByAddress: spotByAddress,
        poolLiquidityUsd: poolLiquidity,
        poolLiquidityByAddress: poolLiquidityByAddr,
      }),
    [
      displayedTicket,
      effectiveFeeBps,
      spotPrices,
      spotByAddress,
      poolLiquidity,
      poolLiquidityByAddr,
    ]
  );

  const shareUrl = useMemo(() => buildRfqShareUrl(displayedTicket), [displayedTicket]);
  const sharePath = useMemo(() => buildRfqSharePath(displayedTicket), [displayedTicket]);
  const counterHref = useMemo(
    () => buildCounterCreateHref(displayedTicket),
    [displayedTicket]
  );
  const makerCreateHref = useMemo(() => {
    const qs = new URLSearchParams({
      side: displayedTicket.side,
      baseAddr: displayedTicket.baseTokenAddress,
      baseSym: displayedTicket.baseTokenSymbol,
      baseDec: String(displayedTicket.baseTokenDecimals),
      quoteAddr: displayedTicket.quoteTokenAddress,
      quoteSym: displayedTicket.quoteTokenSymbol,
      quoteDec: String(displayedTicket.quoteTokenDecimals),
      qty: displayedTicket.quantityHuman.replace(/,/g, "").trim(),
      autoLimit: "1",
    });
    return `/app/create?${qs.toString()}`;
  }, [displayedTicket]);

  const xShareUrl = useMemo(
    () => buildRfqXIntentUrl(displayedTicket, shareUrl),
    [displayedTicket, shareUrl]
  );

  const handleCopyShareLink = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(shareUrl);
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2200);
  };

  const handleCopyAgentTicket = (agent: PublicAgentView) => {
    const ticket = buildRfqTicketFromAgent(agent);
    const url = buildRfqShareUrl(ticket);
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url);
    }
    setCopiedCardId(agent.id);
    window.setTimeout(() => setCopiedCardId(null), 2000);
  };

  const applyQuickPreset = (preset: QuickPreset) => {
    const b = findPresetIndexBySymbol(preset.baseSymbol, defaultBaseIdx);
    const q = findPresetIndexBySymbol(preset.quoteSymbol, defaultQuoteIdx);
    setSide(preset.side);
    setBaseIdx(b);
    setQuoteIdx(q);
    setQuantityHuman(preset.qty);
  };

  const handleSelectBase = (newBaseIdx: number) => {
    setBaseIdx(newBaseIdx);
    if (newBaseIdx === quoteIdx) {
      setQuoteIdx(newBaseIdx === 0 ? 1 : 0);
    }
    const sym = SOLANA_TOKEN_PRESETS[newBaseIdx]?.symbol ?? "SOL";
    setQuantityHuman(getDefaultQuantityForAsset(sym));
  };

  const handleSelectQuote = (newQuoteIdx: number) => {
    setQuoteIdx(newQuoteIdx);
    if (newQuoteIdx === baseIdx) {
      setBaseIdx(newQuoteIdx === 0 ? 1 : 0);
    }
  };

  const counterVerb = displayedTicket.side === "SELL" ? "Buy" : "Sell";
  const makerVerb = displayedTicket.side === "SELL" ? "Selling" : "Buying";
  const formattedQty = formatHumanQuantityDisplay(displayedTicket.quantityHuman);

  return (
    <div className="space-y-12">
      {/* Shared Link Incoming Banner (shown when user opened a specific ?side=... or ?id=... link) */}
      {sharedTicketFromUrl && (
        <div className="border border-[#34D399]/45 bg-[#0A1713] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-[#34D399] shadow-[0_0_12px_rgba(52,211,153,0.9)]" />
            <div className="text-xs sm:text-sm text-[#E6F8F0]">
              <strong className="font-semibold">Direct OTC Deal Ticket Loaded.</strong>{" "}
              Review the exact trade terms and DEX slippage savings below, then click{" "}
              <span className="font-mono-tech text-[#6EE7B7]">
                {counterVerb} {formattedQty} {displayedTicket.baseTokenSymbol}
              </span>{" "}
              to match in one click.
            </div>
          </div>

          <Link
            href="/rfq"
            className="font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3] hover:text-white underline underline-offset-4"
          >
            Create Your Own Link →
          </Link>
        </div>
      )}

      {/* Main Split Grid: Left = Simple Composer (or How It Works when viewing shared ticket), Right = Live OTC Deal Ticket */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* LEFT COLUMN (5 cols): Interactive Link Builder */}
        <div className="lg:col-span-5 border border-[var(--border)] bg-[#0E1117] p-6 sm:p-7 space-y-6">
          <div className="space-y-1.5">
            <div className="font-mono-tech text-[11px] uppercase tracking-[0.18em] text-[#E2BE84]">
              STEP 1 · CONFIGURE OTC DEAL LINK
            </div>
            <h2 className="text-xl font-semibold text-[#F2EEE6]">
              {sharedTicketFromUrl ? "Customize or Build Another Link" : "Build a Shareable OTC Ticket"}
            </h2>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Pick any Solana Mainnet asset and block size. Copy the generated link and drop it
              into X, Telegram, or Discord so any counterparty can fill your trade with zero DEX
              slippage.
            </p>
          </div>

          {/* 1-Click Presets */}
          <div className="space-y-2">
            <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              1-Click Block Presets
            </div>
            <div className="grid grid-cols-2 gap-2">
              {QUICK_TICKET_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyQuickPreset(preset)}
                  className="border border-[var(--border-subtle)] bg-[#090B10] px-3 py-2 text-left font-mono-tech text-[11px] text-[#C6CBD3] hover:border-[#B08D57] hover:text-[#F2EEE6] transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Side Toggle */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setSide("SELL")}
              className={`py-2.5 font-mono-tech text-xs uppercase tracking-wider border transition-colors ${
                side === "SELL"
                  ? "border-[#F2EEE6] bg-[#171C26] text-[#F2EEE6]"
                  : "border-[var(--border-subtle)] bg-[#090B10] text-[var(--text-muted)] hover:text-[#F2EEE6]"
              }`}
            >
              ↑ I Want to Sell
            </button>
            <button
              type="button"
              onClick={() => setSide("BUY")}
              className={`py-2.5 font-mono-tech text-xs uppercase tracking-wider border transition-colors ${
                side === "BUY"
                  ? "border-[#F2EEE6] bg-[#171C26] text-[#F2EEE6]"
                  : "border-[var(--border-subtle)] bg-[#090B10] text-[var(--text-muted)] hover:text-[#F2EEE6]"
              }`}
            >
              ↓ I Want to Buy
            </button>
          </div>

          {/* Token Pair Selectors */}
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2.5 items-end">
            <label className="block space-y-1.5">
              <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Asset ({side === "SELL" ? "Selling" : "Buying"})
              </span>
              <select
                value={baseIdx}
                onChange={(e) => handleSelectBase(Number(e.target.value))}
                className="w-full border border-[var(--border)] bg-[#090B10] px-3 py-2.5 font-mono-tech text-sm text-[#F2EEE6] focus:border-[#E2BE84] focus:outline-none"
              >
                {SOLANA_TOKEN_PRESETS.map((tok, i) => (
                  <option key={tok.address} value={i}>
                    {tok.symbol} · {tok.category}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => {
                const prevB = baseIdx;
                setBaseIdx(quoteIdx);
                setQuoteIdx(prevB);
              }}
              title="Swap Asset & Payment Token"
              className="border border-[var(--border-subtle)] bg-[#090B10] p-2.5 text-[var(--text-muted)] hover:border-[#C6CBD3] hover:text-[#F2EEE6] transition-colors self-end"
            >
              <ArrowLeftRight className="h-4 w-4" />
            </button>

            <label className="block space-y-1.5">
              <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Settle In
              </span>
              <select
                value={quoteIdx}
                onChange={(e) => handleSelectQuote(Number(e.target.value))}
                className="w-full border border-[var(--border)] bg-[#090B10] px-3 py-2.5 font-mono-tech text-sm text-[#F2EEE6] focus:border-[#E2BE84] focus:outline-none"
              >
                {SOLANA_TOKEN_PRESETS.map((tok, i) => (
                  <option key={tok.address} value={i}>
                    {tok.symbol}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Quantity Input + Quick Amounts */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Block Size ({SOLANA_TOKEN_PRESETS[baseIdx]?.symbol})
              </span>
              <div className="flex items-center gap-1.5">
                {getQuickAmountsForAsset(SOLANA_TOKEN_PRESETS[baseIdx]?.symbol ?? "SOL").map(
                  (amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setQuantityHuman(amt)}
                      className="border border-[var(--border-subtle)] bg-[#090B10] px-2 py-0.5 font-mono-tech text-[10px] text-[#C6CBD3] hover:border-[#C6CBD3] hover:text-white"
                    >
                      {formatHumanQuantityDisplay(amt)}
                    </button>
                  )
                )}
              </div>
            </div>
            <input
              type="text"
              inputMode="decimal"
              value={quantityHuman}
              onChange={(e) => setQuantityHuman(e.target.value)}
              placeholder="Enter amount..."
              className="w-full border border-[var(--border)] bg-[#090B10] px-3.5 py-2.5 font-mono-tech text-base text-[#F2EEE6] focus:border-[#E2BE84] focus:outline-none"
            />
          </div>

          {/* Partner Fee Tier Toggle */}
          <div className="border border-[var(--border-subtle)] bg-[#090B10] p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="font-mono-tech text-xs text-[#F2EEE6]">
                {BRAND.tokenSymbol} Holder 50% Fee Discount
              </div>
              <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                {BRAND.intpThresholdHuman}+ {BRAND.tokenSymbol} in wallet lowers fee from 0.20% to 0.10%
              </div>
            </div>
            <button
              type="button"
              onClick={() => setHolderFeePreview((v) => !v)}
              className={`px-3 py-1.5 font-mono-tech text-[11px] uppercase tracking-wider border transition-colors ${
                holderFeePreview
                  ? "border-[#B08D57] bg-[#B08D57]/20 text-[#F2EEE6]"
                  : "border-[var(--border)] bg-[#11151E] text-[var(--text-muted)]"
              }`}
            >
              {holderFeePreview ? "0.10% Active" : "0.20% Base"}
            </button>
          </div>

          {/* Launch Maker Mandate CTA */}
          <div className="pt-1 border-t border-[var(--border-subtle)] flex flex-col gap-2.5">
            <Link
              href={makerCreateHref}
              className="w-full inline-flex items-center justify-center gap-2 border border-[var(--border)] bg-[#141923] px-4 py-3 font-mono-tech text-xs uppercase tracking-wider text-[#F2EEE6] hover:border-[#F2EEE6] transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#E2BE84]" />
              <span>
                Post This {displayedTicket.side} Offer On-Chain First →
              </span>
            </Link>
          </div>
        </div>

        {/* RIGHT COLUMN (7 cols): Live Interactive OTC Deal Ticket */}
        <div className="lg:col-span-7 border border-[#C6CBD3]/30 bg-[linear-gradient(145deg,#121722_0%,#090C12_100%)] p-6 sm:p-8 space-y-6 shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
          {/* Ticket Top Bar: Status + Shareable URL Pill */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="inline-flex items-center gap-2 font-mono-tech text-[11px] uppercase tracking-[0.16em]">
              <span
                className={`h-2 w-2 rounded-full ${
                  matchedLiveAgent
                    ? "bg-[#34D399] shadow-[0_0_10px_rgba(52,211,153,0.9)]"
                    : displayedTicket.isPrivate
                      ? "bg-[#E2BE84]"
                      : "bg-[#4D8B84]"
                }`}
              />
              <span className="text-[#F2EEE6]">
                {matchedLiveAgent
                  ? `LIVE MANDATE · ${matchedLiveAgent.status.toUpperCase()}`
                  : displayedTicket.isPrivate
                    ? "PRIVATE DIRECT RFQ TICKET"
                    : "SHAREABLE OTC DEAL TICKET"}
              </span>
            </div>

            <div className="inline-flex items-center gap-2 border border-white/10 bg-[#07090E] px-3 py-1 font-mono-tech text-[11px] text-[#C6CBD3] max-w-full">
              <Link2 className="h-3 w-3 text-[#E2BE84] shrink-0" />
              <span className="truncate max-w-[240px] sm:max-w-[300px]">
                munara.fun{sharePath}
              </span>
            </div>
          </div>

          {/* Core Deal Headline */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <MandateSideBadge side={displayedTicket.side} />
              {matchedLiveAgent &&
                isProtocolLiquidityAgentName(matchedLiveAgent.name) && (
                  <ProtocolLiquidityBadge />
                )}
              <span className="border border-[#34D399]/35 bg-[#34D399]/10 px-2.5 py-0.5 font-mono-tech text-[10px] uppercase tracking-wider text-[#6EE7B7]">
                0.00% DEX Slippage · Zero Chart Impact
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-white/10 bg-[#080B10] p-5">
              <div className="space-y-1">
                <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Maker Offer ({makerVerb})
                </div>
                <div className="font-mono-tech text-2xl sm:text-3xl font-semibold text-[#F2EEE6] break-words">
                  {formattedQty}{" "}
                  <span className="text-[#E2BE84]">{displayedTicket.baseTokenSymbol}</span>
                </div>
                <div className="font-mono-tech text-xs text-[var(--text-muted)]">
                  {ammSavings
                    ? `Live Block Notional: ~$${ammSavings.spotValueUsd.toLocaleString("en-US", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}`
                    : "Settled on Solana Mainnet"}
                </div>
              </div>

              <div className="space-y-1 sm:border-l sm:border-white/10 sm:pl-5">
                <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Estimated Mid-Market Settlement
                </div>
                <div className="font-mono-tech text-2xl sm:text-3xl font-semibold text-[#F2EEE6] break-words">
                  ~{spotQuoteEstimate ? spotQuoteEstimate.spotTotalHuman : "..."}{" "}
                  <span className="text-[#C6CBD3]">{displayedTicket.quoteTokenSymbol}</span>
                </div>
                <div className="font-mono-tech text-xs text-[#6EE7B7]">
                  Rate: 1 {displayedTicket.baseTokenSymbol} ≈{" "}
                  {spotQuoteEstimate ? spotQuoteEstimate.unitRateHuman : "..."}{" "}
                  {displayedTicket.quoteTokenSymbol}
                </div>
              </div>
            </div>
          </div>

          {/* Plain-English DEX Slippage vs Munara OTC Comparison */}
          {ammSavings && (
            <div className="border border-[#B08D57]/40 bg-[#0D1017] p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-tech text-[11px] uppercase tracking-[0.15em] text-[#E2BE84]">
                  WHY SETTLE THIS BLOCK VIA DIRECT OTC?
                </span>
                <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                  DEX Pool Depth: ~$
                  {ammSavings.poolLiquidityUsd >= 1_000_000
                    ? `${(ammSavings.poolLiquidityUsd / 1_000_000).toFixed(2)}M`
                    : `${(ammSavings.poolLiquidityUsd / 1_000).toFixed(1)}K`}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono-tech text-xs">
                <div className="border border-white/[0.07] bg-[#080A0F] p-3.5 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Regular AMM Swap
                  </div>
                  <div className="text-base font-medium text-[#E28A73]">
                    {ammSavings.exceedsPoolDepth
                      ? "Exceeds Safe Pool Depth"
                      : `-${ammSavings.ammTotalLossPct.toFixed(2)}% Lost to Slippage`}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    ~{ammSavings.ammEffectiveQuoteHuman} {displayedTicket.quoteTokenSymbol} · Moves
                    public chart
                  </div>
                </div>

                <div className="border border-[#34D399]/35 bg-[#091411] p-3.5 space-y-1">
                  <div className="text-[10px] tracking-wider text-[#6EE7B7]">
                    Munara Direct OTC
                  </div>
                  <div className="text-base font-medium text-[#4ADE80]">
                    0.00% Slippage ({(effectiveFeeBps / 100).toFixed(2)}% Fee)
                  </div>
                  <div className="text-[11px] text-[#D1FAE5]">
                    ~{ammSavings.munaraEffectiveQuoteHuman} {displayedTicket.quoteTokenSymbol} ·
                    Saved +{ammSavings.netSavedQuoteHuman} {displayedTicket.quoteTokenSymbol}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Security & Counterparty Guarantees */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono-tech text-[11px]">
            <a
              href={SOLSCAN_TREASURY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="border border-white/10 bg-[#080B10] p-3 hover:border-[#6EE7B7] transition-colors space-y-1"
            >
              <div className="flex items-center gap-1.5 text-[#6EE7B7]">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Atomic Co-Sign</span>
              </div>
              <div className="text-[var(--text-muted)]">
                Treasury {shortenAddress(TREASURY_SOLANA_ADDRESS, 4)} ↗
              </div>
            </a>

            <div className="border border-white/10 bg-[#080B10] p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[#E2BE84]">
                <Lock className="h-3.5 w-3.5" />
                <span>Private Limits</span>
              </div>
              <div className="text-[var(--text-muted)]">
                Reservation price is never exposed on-chain
              </div>
            </div>

            <div className="border border-white/10 bg-[#080B10] p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[#F2EEE6]">
                <Sparkles className="h-3.5 w-3.5 text-[#4D8B84]" />
                <span>Non-Custodial</span>
              </div>
              <div className="text-[var(--text-muted)]">
                Funds move only on your wallet signature
              </div>
            </div>
          </div>

          {/* Primary Action Bar: 1-Click Counter Deal + Copy Shareable Link + Share on X */}
          <div className="pt-2 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
            <Link
              href={counterHref}
              className="flex-1 inline-flex items-center justify-center gap-2 bg-[#F2EEE6] px-6 py-3.5 font-mono-tech text-xs sm:text-sm font-semibold uppercase tracking-wider text-[#080A0F] hover:bg-white transition-colors"
            >
              <span>
                {counterVerb} {formattedQty} {displayedTicket.baseTokenSymbol} (Zero Slippage)
              </span>
              <ArrowRight className="h-4 w-4" />
            </Link>

            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex items-center justify-center gap-2 border border-[#E2BE84]/60 bg-[#E2BE84]/15 px-4 py-3.5 font-mono-tech text-xs uppercase tracking-wider text-[#F2EEE6] hover:bg-[#E2BE84]/25 transition-colors"
            >
              {copiedLink ? (
                <>
                  <Check className="h-4 w-4 text-[#4ADE80]" />
                  <span>Link Copied ✓</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-[#E2BE84]" />
                  <span>Copy Deal Link</span>
                </>
              )}
            </button>

            <a
              href={xShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 border border-[var(--border)] bg-[#0D1118] px-4 py-3.5 font-mono-tech text-xs uppercase tracking-wider text-[#F2EEE6] hover:border-[#F2EEE6] transition-colors"
            >
              <XIcon className="h-3.5 w-3.5" />
              <span>Post to X</span>
            </a>
          </div>
        </div>
      </div>

      {/* Live Open OTC Tickets on Solana Mainnet */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <div className="font-mono-tech text-[11px] uppercase tracking-[0.18em] text-[#4D8B84]">
              LIVE ORDERBOOK TICKETS · SOLANA MAINNET
            </div>
            <h2 className="mt-1 text-2xl font-semibold text-[#F2EEE6]">
              Open OTC Deals Ready to Share or Fill
            </h2>
          </div>

          <Link
            href="/app/network"
            className="inline-flex items-center gap-1.5 font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3] hover:text-white"
          >
            <span>Open Full Terminal Market</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loadingNetwork ? (
          <div className="border border-[var(--border-subtle)] bg-[#0C0F15] p-8 text-center font-mono-tech text-xs text-[var(--text-muted)]">
            Loading live OTC mandates from Solana Mainnet...
          </div>
        ) : liveAgents.length === 0 ? (
          <div className="border border-[var(--border-subtle)] bg-[#0C0F15] p-8 text-center space-y-3">
            <div className="text-sm text-[#C6CBD3]">
              No public mandates open right now. Use the composer above to create the first
              shareable OTC ticket!
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {liveAgents.slice(0, 6).map((ag) => {
              const ticket = buildRfqTicketFromAgent(ag);
              const takeHref = buildCounterCreateHref(ticket);
              const inspectHref = buildRfqSharePath(ticket);
              const qtyText = formatHumanQuantityDisplay(ticket.quantityHuman);
              const isCopied = copiedCardId === ag.id;

              return (
                <div
                  key={ag.id}
                  className="border border-[var(--border-subtle)] bg-[#0D1017] p-5 flex flex-col justify-between gap-4 hover:border-[#C6CBD3]/45 transition-colors"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <MandateSideBadge side={ag.side} />
                      {isProtocolLiquidityAgentName(ag.name) ? (
                        <ProtocolLiquidityBadge />
                      ) : (
                        <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#4ADE80]">
                          ● LIVE
                        </span>
                      )}
                    </div>

                    <div className="font-mono-tech text-lg font-semibold text-[#F2EEE6]">
                      {ag.side === "SELL" ? "Sell" : "Buy"} {qtyText}{" "}
                      <span className="text-[#E2BE84]">{ag.baseTokenSymbol}</span>{" "}
                      <span className="text-xs font-normal text-[var(--text-muted)]">
                        for {ag.quoteTokenSymbol}
                      </span>
                    </div>

                    <div className="font-mono-tech text-[11px] text-[var(--text-muted)] truncate">
                      {ag.name}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/[0.06]">
                    <Link
                      href={takeHref}
                      className="flex-1 text-center bg-[#F2EEE6] px-3 py-2 font-mono-tech text-[11px] font-semibold uppercase tracking-wider text-[#090B10] hover:bg-white transition-colors"
                    >
                      {ag.side === "SELL" ? "Buy" : "Sell"} →
                    </Link>

                    <Link
                      href={inspectHref}
                      className="border border-[var(--border)] bg-[#11151E] px-2.5 py-2 font-mono-tech text-[11px] text-[#C6CBD3] hover:text-white transition-colors"
                    >
                      Ticket
                    </Link>

                    <button
                      type="button"
                      onClick={() => handleCopyAgentTicket(ag)}
                      className="border border-[var(--border)] bg-[#11151E] px-2.5 py-2 font-mono-tech text-[11px] text-[#E2BE84] hover:border-[#E2BE84] transition-colors inline-flex items-center gap-1"
                      title="Copy Shareable Deal Link"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3 w-3 text-[#4ADE80]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3 w-3" />
                          <span>Share</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default function ShareableRfqPage() {
  const [copiedCa, setCopiedCa] = useState(false);
  const ca = BRAND.intpContractAddress;

  const handleCopyCa = () => {
    if (!ca) return;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(ca);
    }
    setCopiedCa(true);
    window.setTimeout(() => setCopiedCa(false), 2000);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--background)] text-[var(--text-primary)]">
      <SiteHeader />

      <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-8 lg:px-12 py-10 sm:py-14 space-y-10">
        {/* Clear Plain-English Hero */}
        <section className="space-y-3 max-w-3xl">
          <div className="inline-flex items-center gap-2 font-mono-tech text-xs uppercase tracking-[0.2em] text-[#E2BE84]">
            <span className="h-2 w-2 rounded-full bg-[#34D399] shadow-[0_0_12px_rgba(52,211,153,0.9)]" />
            <span>PHASE II MILESTONE 02 · SHAREABLE OTC DEAL LINKS</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight text-[#F2EEE6] leading-[1.06]">
            Send any OTC trade{" "}
            <span className="text-[#E2BE84]">as a single link.</span>
          </h1>

          <p className="text-sm sm:text-base text-[#C6CBD3]/85 leading-relaxed">
            Turn any SOL, USDC, JUP, RAY, BONK, or SPL block trade into a direct
            deal ticket for X, Telegram, or Discord. Counterparties inspect live DEX slippage
            savings in one view and settle atomically through{" "}
            <strong className="text-[#F2EEE6]">Munara Atomic OTC</strong> with zero chart impact.
          </p>
        </section>

        <Suspense
          fallback={
            <div className="border border-[var(--border-subtle)] bg-[#0E1117] p-10 text-center font-mono-tech text-xs text-[var(--text-muted)]">
              Loading interactive OTC Deal Ticket...
            </div>
          }
        >
          <RfqWorkspaceInner />
        </Suspense>

        {/* Raw-HTML Verified Token Contract Strip (shown when token mint is live) */}
        {ca ? (
          <section className="border border-[var(--border-subtle)] bg-[#0C0F15] p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                OFFICIAL {BRAND.tokenSymbol} MINT ADDRESS (SOLANA MAINNET) · HOLD {BRAND.intpThresholdHuman}+ FOR 50% FEE DISCOUNT
              </div>
              <div className="mt-1 font-mono-tech text-sm text-[#F2EEE6] select-all break-all">
                {ca}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleCopyCa}
                className="inline-flex items-center gap-2 border border-[var(--border)] bg-[#11151E] px-3.5 py-2 font-mono-tech text-xs text-[#F2EEE6] hover:border-[#C6CBD3] transition-colors"
              >
                {copiedCa ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[#C6CBD3]" />
                    <span>Copy CA</span>
                  </>
                )}
              </button>

              {BRAND.tokenBuyUrl ? (
                <a
                  href={BRAND.tokenBuyUrl}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-2 border border-[#B08D57] bg-[#B08D57]/18 px-4 py-2 font-mono-tech text-xs uppercase tracking-wider text-[#F2EEE6] hover:bg-[#B08D57]/28 transition-colors"
                >
                  <span>{BRAND.tokenBuyLabel}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
            </div>
          </section>
        ) : null}
      </main>

      <SiteFooter />
    </div>
  );
}
