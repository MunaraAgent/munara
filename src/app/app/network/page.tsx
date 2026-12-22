"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, ExternalLink, Link2, Plus, RefreshCw } from "lucide-react";
import { SOLANA_MAINNET_DEFAULTS } from "@/config/env";
import { useTerminalWorkspace } from "@/providers/TerminalProvider";
import { formatTokenUnits } from "@/lib/math";
import {
  buildCounterCreateHref,
  buildRfqShareUrl,
  buildRfqTicketFromAgent,
} from "@/lib/rfqLinks";
import {
  DEFAULT_TOKEN_SPOT_USD,
  computeSuggestedLimitQuote,
  fetchLiveSpotPricesUsd,
} from "@/lib/spotPricing";
import { shortenAddress } from "@/lib/tokens";
import type { PublicAgentView } from "@/lib/types";
import {
  LiveNetworkTopology,
  ProtocolRadarCanvas,
  type TopologyLinkItem,
} from "@/components/terminal/TerminalVisuals";
import {
  MandateSideBadge,
  ProtocolLiquidityBadge,
  StatusBadge,
  TerminalSectionHeader,
  isProtocolLiquidityAgentName,
} from "@/components/terminal/TerminalPrimitives";

export default function AgentNetworkPage() {
  const { isLite, pushToast } = useTerminalWorkspace();
  const [agents, setAgents] = useState<PublicAgentView[]>([]);
  const [links, setLinks] = useState<TopologyLinkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sideFilter, setSideFilter] = useState<"ALL" | "SELL" | "BUY">("ALL");

  const handleCopyDealLink = (ag: PublicAgentView) => {
    const url = buildRfqShareUrl(buildRfqTicketFromAgent(ag));
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url);
    }
    setCopiedId(ag.id);
    pushToast("success", "Shareable OTC Deal Link copied to clipboard");
    window.setTimeout(() => setCopiedId(null), 2000);
  };
  const [pairFilter, setPairFilter] = useState<string>("ALL");
  const [spotPrices, setSpotPrices] =
    useState<Record<string, number>>(DEFAULT_TOKEN_SPOT_USD);
  const [spotByAddress, setSpotByAddress] = useState<Record<string, number>>({});

  const loadNetwork = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/network", { cache: "no-store" });
      const data = await res.json();
      setAgents(data.agents ?? []);
      setLinks(data.activeNegotiationLinks ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNetwork();
    fetchLiveSpotPricesUsd()
      .then((snap) => {
        setSpotPrices(snap.pricesUsd);
        if (snap.pricesByAddress) setSpotByAddress(snap.pricesByAddress);
      })
      .catch(() => {});
  }, [loadNetwork]);

  const pairs = useMemo(() => {
    const set = new Set(agents.map((a) => `${a.baseTokenSymbol}/${a.quoteTokenSymbol}`));
    return ["ALL", ...Array.from(set)];
  }, [agents]);

  const filtered = useMemo(
    () =>
      agents
        .filter((a) => {
          if (isLite && a.status !== "Active" && a.status !== "Matching") return false;
          if (sideFilter !== "ALL" && a.side !== sideFilter) return false;
          const p = `${a.baseTokenSymbol}/${a.quoteTokenSymbol}`;
          if (pairFilter !== "ALL" && p !== pairFilter) return false;
          return true;
        })
        .sort((a, b) => {
          const aDesk = isProtocolLiquidityAgentName(a.name) ? 1 : 0;
          const bDesk = isProtocolLiquidityAgentName(b.name) ? 1 : 0;
          return bDesk - aDesk;
        }),
    [agents, isLite, sideFilter, pairFilter]
  );

  const sellers = filtered.filter((a) => a.side === "SELL");
  const buyers = filtered.filter((a) => a.side === "BUY");

  return (
    <div className="space-y-6">
      <TerminalSectionHeader
        kicker="PUBLIC INTENT TOPOLOGY · PRIVATE LIMITS REDACTED"
        title={isLite ? "Live Market" : "Agent Network"}
        liveDot
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <Link href="/rfq" className="term-btn-secondary px-3.5 py-2">
              <Link2 className="h-3.5 w-3.5 text-[#E2BE84]" />
              <span>{isLite ? "Shareable Link" : "RFQ Link Builder"}</span>
            </Link>
            <button
              type="button"
              onClick={() => void loadNetwork()}
              className="term-btn-secondary px-3.5 py-2"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#C6CBD3] ${loading ? "animate-spin" : ""}`} />
              <span>{isLite ? "Refresh" : "Refresh Topology"}</span>
            </button>
            {isLite && (
              <Link href="/app/create" className="term-btn-primary px-4 py-2">
                <Plus className="h-3.5 w-3.5" />
                <span>Post Offer</span>
              </Link>
            )}
          </div>
        }
      />

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        {(["ALL", "SELL", "BUY"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSideFilter(s)}
            className={`px-3.5 py-1.5 ${sideFilter === s ? "term-tab-active" : "term-tab"}`}
          >
            {s === "ALL"
              ? "All"
              : isLite
              ? s === "SELL"
                ? "Selling"
                : "Buying"
              : `${s} Mandates`}
          </button>
        ))}

        <select
          value={pairFilter}
          onChange={(e) => setPairFilter(e.target.value)}
          aria-label="Filter by asset pair"
          className="term-input w-auto px-3 py-1.5 font-mono-tech text-xs"
        >
          {pairs.map((p) => (
            <option key={p} value={p}>
              {p === "ALL" ? "All Pairs" : p}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="term-card p-8 sm:p-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-4">
              {!isLite && (
                <p className="font-mono-tech text-xs uppercase tracking-[0.2em] text-[#C6CBD3]">
                  SCANNING INTENT MEMPOOL · 0 ACTIVE PUBLIC MANDATES
                </p>
              )}
              <h2 className="text-2xl font-medium text-[#F2EEE6]">
                {isLite
                  ? "No open offers match this filter right now."
                  : "No public active agents are currently registered for this filter."}
              </h2>
              <p className="max-w-lg text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                {isLite
                  ? "Create your own buy or sell offer with a private price limit so counterparties can match against it automatically."
                  : "Munara renders verified backend state only, with zero synthetic orderflow or fake nodes. Deploy a public SELL or BUY mandate to broadcast its asset pair and exact quantity onto the live topology graph while keeping your reservation price hidden."}
              </p>
              <div className="pt-2">
                <Link href="/app/create" className="term-btn-primary px-5 py-2.5">
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isLite ? "Create Offer →" : "Deploy Public Agent →"}</span>
                </Link>
              </div>
            </div>
            <div className="lg:col-span-5 flex justify-center">
              <ProtocolRadarCanvas activeCount={0} agreedCount={0} compact />
            </div>
          </div>
        </div>
      ) : isLite ? (
        /* LITE MODE: CLEAN SCANNABLE OFFER CARDS */
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((ag) => {
            const qty = formatTokenUnits(ag.quantityRaw, ag.baseTokenDecimals);
            const counterSide = ag.side === "SELL" ? "BUY" : "SELL";
            const counterAction = ag.side === "SELL" ? "Buy" : "Sell";
            const est = computeSuggestedLimitQuote({
              side: counterSide,
              quantityHuman: qty,
              baseSymbol: ag.baseTokenSymbol,
              quoteSymbol: ag.quoteTokenSymbol,
              quoteDecimals: ag.quoteTokenDecimals,
              baseAddress: ag.baseTokenAddress,
              quoteAddress: ag.quoteTokenAddress,
              pricesUsd: spotPrices,
              pricesByAddress: spotByAddress,
            });
            return (
              <div
                key={ag.id}
                className="term-card p-5 flex items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <MandateSideBadge side={ag.side} />
                    {isProtocolLiquidityAgentName(ag.name) && <ProtocolLiquidityBadge />}
                  </div>
                  <div className="font-mono-tech text-lg text-[#F2EEE6]">
                    {qty} {ag.baseTokenSymbol}{" "}
                    <span className="text-[#C6CBD3] text-sm">↔ {ag.quoteTokenSymbol}</span>
                  </div>
                  {est && (
                    <div className="font-mono-tech text-[11px] text-[#4D8B84]">
                      Est. market ~{est.spotTotalHuman} {ag.quoteTokenSymbol}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyDealLink(ag)}
                    className="term-btn-secondary px-3 py-2 text-xs"
                    title="Copy direct shareable OTC deal link"
                  >
                    {copiedId === ag.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="h-3.5 w-3.5 text-[#E2BE84]" />
                        <span>Share</span>
                      </>
                    )}
                  </button>

                  <Link
                    href={buildCounterCreateHref(buildRfqTicketFromAgent(ag))}
                    className="term-btn-primary px-4 py-2 text-xs"
                  >
                    <span>
                      {counterAction} {qty} {ag.baseTokenSymbol} →
                    </span>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* PRO MODE: FULL TOPOLOGY GRAPH + DIRECTORY */
        <>
          <LiveNetworkTopology sellers={sellers} buyers={buyers} links={links} />

          {filtered.some((ag) => isProtocolLiquidityAgentName(ag.name)) && (
            <div className="border border-[#B08D57]/35 bg-[#11141A] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <ProtocolLiquidityBadge />
                <span className="text-xs text-[#C6CBD3]">
                  Official protocol-funded standing counterparties backed by real Solana Mainnet
                  balances for instant testing &amp; settlement.
                </span>
              </div>
              <a
                href={`${SOLANA_MAINNET_DEFAULTS.explorerUrl}/account/${SOLANA_MAINNET_DEFAULTS.protocolLiquidityDeskAddress}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[#B08D57] hover:text-[#F2EEE6] transition-colors"
              >
                <span>
                  DESK {shortenAddress(SOLANA_MAINNET_DEFAULTS.protocolLiquidityDeskAddress, 4)} ·
                  VERIFY ON SOLSCAN
                </span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}

          {/* Public Agent Directory (No private reservation thresholds!) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 term-stagger-2">
            {filtered.map((ag) => (
              <div
                key={ag.id}
                className="term-card p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <MandateSideBadge side={ag.side} />
                    {isProtocolLiquidityAgentName(ag.name) && <ProtocolLiquidityBadge />}
                    <span className="text-sm text-[#F2EEE6] font-medium">{ag.name}</span>
                  </div>
                  <div className="mt-1.5 font-mono-tech text-xs text-[#C6CBD3]">
                    Quantity: {formatTokenUnits(ag.quantityRaw, ag.baseTokenDecimals)}{" "}
                    {ag.baseTokenSymbol} · Counter-Asset: {ag.quoteTokenSymbol}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {(ag.status === "Active" || ag.status === "Matching") && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleCopyDealLink(ag)}
                        className="term-btn-secondary px-2.5 py-1.5 text-[10px]"
                        title="Copy Shareable OTC Deal Link"
                      >
                        {copiedId === ag.id ? (
                          <>
                            <Check className="h-3 w-3 text-[#4ADE80]" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="h-3 w-3 text-[#E2BE84]" />
                            <span>Share Link</span>
                          </>
                        )}
                      </button>

                      <Link
                        href={buildCounterCreateHref(buildRfqTicketFromAgent(ag))}
                        className="term-btn-secondary px-3 py-1.5 text-[10px]"
                      >
                        <span>{ag.side === "SELL" ? "Counter BUY" : "Counter SELL"} →</span>
                      </Link>
                    </>
                  )}
                  <StatusBadge status={ag.status} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
