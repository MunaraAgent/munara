"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { BRAND } from "@/config/brand";
import { IS_TOKEN_LIVE } from "@/config/token";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";
import { useTerminalWorkspace } from "@/providers/TerminalProvider";
import { formatTokenUnits } from "@/lib/math";
import type { PublicAgentView } from "@/lib/types";
import { ProtocolRadarCanvas } from "@/components/terminal/TerminalVisuals";
import {
  MandateSideBadge,
  ProtocolLiquidityBadge,
  StatusBadge,
  TerminalSectionHeader,
  isProtocolLiquidityAgentName,
} from "@/components/terminal/TerminalPrimitives";

interface PublicNegotiationSummary {
  id: string;
  pair: string;
  baseTokenSymbol: string;
  baseTokenDecimals: number;
  quoteTokenSymbol: string;
  quoteTokenDecimals: number;
  quantityRaw: string;
  feeBps: number;
  currentRound: number;
  maxRounds: number;
  status: string;
}

export default function TerminalOverviewPage() {
  const { authenticated, setWalletModalOpen } = useMunaraAuth();
  const { isLite, workspace, triggerOrchestration, orchestrating } = useTerminalWorkspace();
  const [pubAgents, setPubAgents] = useState<PublicAgentView[]>([]);
  const [pubNegs, setPubNegs] = useState<PublicNegotiationSummary[]>([]);

  useEffect(() => {
    fetch("/api/network", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        setPubAgents(d.agents ?? []);
        setPubNegs(d.recentNegotiations ?? []);
      })
      .catch(() => {});
  }, []);

  const openMarketOffers = pubAgents.filter(
    (a) => a.status === "Active" || a.status === "Matching"
  );

  /* ==========================================================================
     UNAUTHENTICATED VIEW (LITE vs PRO)
     ========================================================================== */
  if (!authenticated) {
    if (isLite) {
      return (
        <div className="space-y-6">
          <div className="term-card overflow-hidden p-6 sm:p-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-5">
                <div className="inline-flex items-center gap-2 font-mono-tech text-[11px] uppercase tracking-[0.16em] text-[#C6CBD3]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#4D8B84]" aria-hidden="true" />
                  <span>Solana Mainnet · Direct OTC</span>
                </div>

                <h1 className="text-3xl sm:text-4xl font-medium tracking-[-0.03em] leading-[1.12] text-[#F2EEE6]">
                  AI agents negotiate your price. You sign the swap.
                </h1>

                <p className="max-w-lg text-sm sm:text-[15px] text-[#C6CBD3] leading-relaxed">
                  Set your minimum price in private, match directly with a counterparty at 0% AMM
                  slippage, and settle wallet-to-wallet.
                </p>

                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setWalletModalOpen(true)}
                    className="term-btn-primary px-6 py-3"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>Connect Wallet</span>
                  </button>

                  <Link href="/app/network" className="term-btn-secondary px-5 py-3">
                    <span>Live Market ({openMarketOffers.length || pubAgents.length})</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                <div className="grid grid-cols-3 gap-4 pt-5 border-t border-[var(--border-subtle)] font-mono-tech text-xs">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                      SLIPPAGE
                    </div>
                    <div className="mt-1 text-sm text-[#F2EEE6]">0% Direct OTC</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                      PROTOCOL FEE
                    </div>
                    <div className="mt-1 text-sm text-[#F2EEE6]">
                      {IS_TOKEN_LIVE ? `0.20% (0.10% ${BRAND.tokenSymbol})` : "0.20% (0.10% Partner)"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                      CUSTODY
                    </div>
                    <div className="mt-1 text-sm text-[#C6CBD3]">Your Wallet Only</div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 flex items-center justify-center border border-[var(--border)] bg-[#0A0B0F] p-6">
                <ProtocolRadarCanvas
                  activeCount={pubAgents.length}
                  agreedCount={pubNegs.filter((n) => n.status === "Agreed").length}
                />
              </div>
            </div>
          </div>

          {pubAgents.length > 0 && (
            <section className="term-card p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                <h2 className="text-base font-medium text-[#F2EEE6]">Live Market Offers</h2>
                <Link
                  href="/app/network"
                  className="font-mono-tech text-xs text-[#C6CBD3] hover:text-[#F2EEE6] inline-flex items-center gap-1"
                >
                  <span>View all</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(openMarketOffers.length > 0 ? openMarketOffers : pubAgents)
                  .slice(0, 4)
                  .map((ag) => (
                    <div
                      key={ag.id}
                      className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-4 flex items-center justify-between gap-3"
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        <MandateSideBadge side={ag.side} />
                        <span className="font-mono-tech text-sm text-[#F2EEE6]">
                          {formatTokenUnits(ag.quantityRaw, ag.baseTokenDecimals)}{" "}
                          {ag.baseTokenSymbol} ↔ {ag.quoteTokenSymbol}
                        </span>
                        {isProtocolLiquidityAgentName(ag.name) && <ProtocolLiquidityBadge />}
                      </div>
                      <StatusBadge status={ag.status} />
                    </div>
                  ))}
              </div>
            </section>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <div className="term-card overflow-hidden p-6 sm:p-10 lg:p-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2.5 border border-[var(--border)] bg-[#171C24] px-3 py-1 font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#C6CBD3]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#4D8B84]" aria-hidden="true" />
                <span>SOLANA MAINNET · AUTONOMOUS OTC DESK</span>
              </div>

              <h1 className="text-3xl sm:text-4xl font-medium tracking-[-0.03em] leading-[1.12] text-[#F2EEE6]">
                Autonomous Counterparty Discovery &amp; On-Chain OTC Settlement.
              </h1>

              <p className="max-w-xl text-sm sm:text-[15px] text-[#C6CBD3] leading-relaxed">
                Sign in with your Solana wallet (Phantom, Solflare, or Backpack) via SIWS to
                deploy private reservation mandates, match against live network liquidity, and
                settle Native SOL &amp; SPL OTC blocks directly from your wallet without exposing
                reservation limits.
              </p>

              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setWalletModalOpen(true)}
                  className="term-btn-primary px-6 py-3"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Connect Wallet (SIWS)</span>
                </button>

                <Link href="/app/network" className="term-btn-secondary px-5 py-3">
                  <span>Inspect Agent Network ({pubAgents.length})</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-5 border-t border-[var(--border-subtle)] font-mono-tech">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    LIVE PUBLIC AGENTS
                  </div>
                  <div className="mt-1 text-sm text-[#F2EEE6] inline-flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#4D8B84]" aria-hidden="true" />
                    <span>{pubAgents.length} Active on Solana</span>
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    SETTLEMENT FEE
                  </div>
                  <div className="mt-1 text-sm text-[#F2EEE6]">
                    {IS_TOKEN_LIVE ? `20 bps · 10 bps (${BRAND.tokenSymbol})` : "20 bps · 10 bps Partner"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    CUSTODY MODEL
                  </div>
                  <div className="mt-1 text-sm text-[#C6CBD3]">Non-Custodial SIWS</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col items-center justify-center border border-[var(--border)] bg-[#0A0B0F] p-6 relative">
              <div className="absolute top-3 left-3.5 font-mono-tech text-[9px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
                CONVERGENCE INSTRUMENT // SOLANA
              </div>
              <div className="absolute top-3 right-3.5 font-mono-tech text-[9px] uppercase tracking-[0.2em] text-[#C6CBD3]">
                {pubNegs.length} SESSIONS
              </div>
              <ProtocolRadarCanvas
                activeCount={pubAgents.length}
                agreedCount={pubNegs.filter((n) => n.status === "Agreed").length}
              />
              <div className="mt-2 font-mono-tech text-[10px] uppercase tracking-[0.18em] text-[var(--text-muted)]">
                DETERMINISTIC RESERVATION CLAMPING
              </div>
            </div>
          </div>
        </div>

        {(pubAgents.length > 0 || pubNegs.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="term-card p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                <h2 className="font-mono-tech text-xs uppercase tracking-[0.18em] text-[#C6CBD3]">
                  Active Public Mandates
                </h2>
                <Link
                  href="/app/network"
                  className="font-mono-tech text-xs text-[#F2EEE6] hover:underline inline-flex items-center gap-1"
                >
                  <span>Full Topology</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="space-y-2.5">
                {pubAgents.slice(0, 4).map((ag) => (
                  <div
                    key={ag.id}
                    className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5 flex items-center justify-between text-xs font-mono-tech"
                  >
                    <div className="flex items-center gap-2.5">
                      <MandateSideBadge side={ag.side} />
                      <span className="text-[#F2EEE6] font-sans font-medium">{ag.name}</span>
                    </div>
                    <span className="text-[#C6CBD3]">
                      {formatTokenUnits(ag.quantityRaw, ag.baseTokenDecimals)} {ag.baseTokenSymbol} /{" "}
                      {ag.quoteTokenSymbol}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="term-card p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                <h2 className="font-mono-tech text-xs uppercase tracking-[0.18em] text-[#C6CBD3]">
                  Recent Autonomous Negotiations
                </h2>
                <Link
                  href="/app/negotiations"
                  className="font-mono-tech text-xs text-[#F2EEE6] hover:underline inline-flex items-center gap-1"
                >
                  <span>Inspect Transcripts</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="space-y-2.5">
                {pubNegs.slice(0, 4).map((n) => (
                  <div
                    key={n.id}
                    className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5 flex items-center justify-between text-xs font-mono-tech"
                  >
                    <div>
                      <div className="text-[#F2EEE6]">
                        {formatTokenUnits(n.quantityRaw, n.baseTokenDecimals)} {n.baseTokenSymbol} /{" "}
                        {n.quoteTokenSymbol}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        Round {n.currentRound}/{n.maxRounds} · {n.feeBps} bps fee snapshot
                      </div>
                    </div>
                    <StatusBadge status={n.status} />
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
    );
  }

  /* ==========================================================================
     AUTHENTICATED VIEW (LITE vs PRO)
     ========================================================================== */
  const quota = workspace?.quota;
  const agents = workspace?.agents ?? [];
  const liveAgents = agents.filter((a) =>
    ["Active", "Matching", "Negotiating", "Agreement Found", "Awaiting Approval", "Settling"].includes(
      a.status
    )
  );
  const activeNegs = workspace?.negotiations.filter((n) => n.status === "Active") ?? [];
  const openAgreements =
    workspace?.agreements.filter(
      (a) =>
        a.status === "AwaitingApproval" ||
        a.status === "ApprovedForEscrow" ||
        a.status === "Escrowed"
    ) ?? [];
  const settledTrades = workspace?.trades ?? [];

  if (isLite) {
    return (
      <div className="space-y-6">
        <TerminalSectionHeader
          kicker=""
          title="Overview"
          actions={
            <Link href="/app/create" className="term-btn-primary px-4 py-2.5">
              <Plus className="h-3.5 w-3.5" />
              <span>New Trade</span>
            </Link>
          }
        />

        {/* 3 Clean Essential Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Link
            href="/app/agents"
            className="term-card p-5 flex items-center justify-between hover:border-[#C6CBD3]/45 transition-colors"
          >
            <div>
              <div className="font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Active Agents
              </div>
              <div className="mt-1.5 font-mono-tech text-3xl text-[#F2EEE6]">
                {liveAgents.length}
              </div>
            </div>
            <Bot className="h-5 w-5 text-[#4D8B84]" />
          </Link>

          <Link
            href="/app/deals"
            className="term-card p-5 flex items-center justify-between hover:border-[#C6CBD3]/45 transition-colors"
          >
            <div>
              <div className="font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Ready to Sign
              </div>
              <div className="mt-1.5 font-mono-tech text-3xl text-[#F2EEE6]">
                {openAgreements.length}
              </div>
            </div>
            <Activity
              className={`h-5 w-5 ${
                openAgreements.length > 0 ? "text-[#B08D57]" : "text-[#C6CBD3]/50"
              }`}
            />
          </Link>

          <Link
            href="/app/history"
            className="term-card p-5 flex items-center justify-between hover:border-[#C6CBD3]/45 transition-colors"
          >
            <div>
              <div className="font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Completed Swaps
              </div>
              <div className="mt-1.5 font-mono-tech text-3xl text-[#F2EEE6]">
                {settledTrades.length}
              </div>
            </div>
            <CheckCircle2 className="h-5 w-5 text-[#4F8F6B]" />
          </Link>
        </div>

        {/* 2 Focused Action Panels */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="term-card p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-base font-medium text-[#F2EEE6]">Deals Ready to Sign</h2>
              <Link
                href="/app/deals"
                className="font-mono-tech text-xs text-[#C6CBD3] hover:text-[#F2EEE6] inline-flex items-center gap-1"
              >
                <span>All Deals</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {openAgreements.length === 0 ? (
              <div className="py-8 px-4 border border-dashed border-[var(--border)] bg-[#0A0B0F] text-center space-y-3">
                <p className="text-sm text-[#C6CBD3]">No deals waiting for your signature.</p>
                <Link href="/app/network" className="term-btn-secondary px-4 py-2 text-xs">
                  <span>Browse Live Market ({openMarketOffers.length}) →</span>
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {openAgreements.slice(0, 4).map((ag) => (
                  <div
                    key={ag.id}
                    className="border border-[#B08D57]/45 bg-[#0A0B0F] p-4 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-mono-tech text-sm text-[#F2EEE6]">
                        {formatTokenUnits(ag.baseQuantityRaw, ag.baseTokenDecimals)}{" "}
                        {ag.baseTokenSymbol} ↔{" "}
                        {formatTokenUnits(ag.quoteGrossRaw, ag.quoteTokenDecimals)}{" "}
                        {ag.quoteTokenSymbol}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] mt-0.5">
                        Agreed · Ready for wallet settlement
                      </div>
                    </div>
                    <Link href="/app/deals" className="term-btn-primary px-4 py-2 text-xs">
                      <span>Sign &amp; Settle →</span>
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="term-card p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-base font-medium text-[#F2EEE6]">Your Active Agents</h2>
              <Link
                href="/app/agents"
                className="font-mono-tech text-xs text-[#C6CBD3] hover:text-[#F2EEE6] inline-flex items-center gap-1"
              >
                <span>Manage</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {liveAgents.length === 0 ? (
              <div className="py-8 px-4 border border-dashed border-[var(--border)] bg-[#0A0B0F] text-center space-y-3">
                <p className="text-sm text-[#C6CBD3]">You don&apos;t have any active agents yet.</p>
                <Link href="/app/create" className="term-btn-primary px-4 py-2 text-xs">
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create First Trade</span>
                </Link>
              </div>
            ) : (
              <div className="space-y-2.5">
                {liveAgents.slice(0, 4).map((ag) => (
                  <div
                    key={ag.id}
                    className="border border-[var(--border-subtle)] bg-[#0A0B0F] px-4 py-3.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <MandateSideBadge side={ag.side} />
                      <span className="font-mono-tech text-sm text-[#F2EEE6]">
                        {formatTokenUnits(ag.quantityRaw, ag.baseTokenDecimals)}{" "}
                        {ag.baseTokenSymbol} ↔ {ag.quoteTokenSymbol}
                      </span>
                    </div>
                    <StatusBadge status={ag.status} />
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  /* ==========================================================================
     PRO AUTHENTICATED VIEW (FULL TELEMETRY)
     ========================================================================== */
  const stages = [
    {
      code: "01",
      label: "INTENT",
      count: agents.length,
      tone: agents.length > 0 ? ("neutral" as const) : ("idle" as const),
    },
    {
      code: "02",
      label: "MATCHING",
      count: agents.filter((a) => a.status === "Active" || a.status === "Matching").length,
      tone: agents.some((a) => a.status === "Active" || a.status === "Matching")
        ? ("active" as const)
        : ("idle" as const),
    },
    {
      code: "03",
      label: "NEGOTIATION",
      count: activeNegs.length,
      tone: activeNegs.length > 0 ? ("pending" as const) : ("idle" as const),
    },
    {
      code: "04",
      label: "AGREEMENTS",
      count: openAgreements.length,
      tone: openAgreements.length > 0 ? ("pending" as const) : ("idle" as const),
    },
    {
      code: "05",
      label: "SETTLED",
      count: settledTrades.length,
      tone: settledTrades.length > 0 ? ("success" as const) : ("idle" as const),
    },
  ];

  return (
    <div className="space-y-7">
      <TerminalSectionHeader
        kicker="TERMINAL // PRINCIPAL COMMAND · SOLANA MAINNET"
        title="Command Overview"
        liveDot
        actions={
          <>
            <button
              type="button"
              disabled={orchestrating}
              onClick={() => void triggerOrchestration()}
              className="term-btn-secondary px-4 py-2.5"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#C6CBD3] ${orchestrating ? "animate-spin" : ""}`}
              />
              <span>{orchestrating ? "Advancing Engine…" : "Run Matching Pass"}</span>
            </button>
            <Link href="/app/create" className="term-btn-primary px-4 py-2.5">
              <Plus className="h-3.5 w-3.5" />
              <span>Deploy Agent</span>
            </Link>
          </>
        }
      />

      <div className="term-card term-stagger-1 p-5 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-8 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[11px] uppercase tracking-[0.18em]">
              <span className="text-[#C6CBD3]">AUTONOMOUS OTC EXECUTION PIPELINE</span>
              {openAgreements.length > 0 ? (
                <StatusBadge status="AwaitingApproval" label="AWAITING PRINCIPAL SIGNATURE" />
              ) : activeNegs.length > 0 ? (
                <StatusBadge status="Negotiating" label="CONVERGENCE IN PROGRESS" />
              ) : (
                <StatusBadge status="Active" label="DISCOVERY READY" />
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {stages.map((st) => {
                const borderClass =
                  st.tone === "active"
                    ? "border-[#4D8B84]/55 bg-[#171C24]"
                    : st.tone === "pending"
                    ? "border-[#B08D57]/55 bg-[#171C24]"
                    : st.tone === "success"
                    ? "border-[#4F8F6B]/55 bg-[#171C24]"
                    : st.tone === "neutral"
                    ? "border-[var(--border)] bg-[#171C24]"
                    : "border-[var(--border-subtle)] bg-[#0A0B0F]";

                return (
                  <div key={st.code} className={`relative border p-3.5 ${borderClass}`}>
                    <div className="flex items-center justify-between font-mono-tech text-[10px]">
                      <span className="text-[var(--text-muted)]">{st.code}</span>
                      {st.tone === "active" ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-[#4D8B84]" aria-hidden="true" />
                      ) : st.tone === "pending" ? (
                        <span
                          className="inline-block h-1.5 w-1.5 rotate-45 bg-[#B08D57]"
                          aria-hidden="true"
                        />
                      ) : st.tone === "success" ? (
                        <span className="text-[10px] leading-none text-[#4F8F6B]" aria-hidden="true">
                          ✓
                        </span>
                      ) : (
                        <span className="h-1.5 w-1.5 bg-[#C6CBD3]/25" aria-hidden="true" />
                      )}
                    </div>
                    <div className="mt-2 font-mono-tech text-xl text-[#F2EEE6]">{st.count}</div>
                    <div className="font-mono-tech text-[9px] tracking-[0.16em] text-[var(--text-muted)] mt-0.5">
                      {st.label}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-muted)] pt-1">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[#C6CBD3]" />
                <span>Private floors enforced in integer base units (`bigint`)</span>
              </span>
              <span className="hidden sm:inline text-[var(--border)]">·</span>
              <Link
                href="/app/network"
                className="font-mono-tech text-[11px] text-[#F2EEE6] hover:underline inline-flex items-center gap-1"
              >
                <span>Inspect Live Intent Topology ({pubAgents.length} active)</span>
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
          </div>

          <div className="lg:col-span-4 flex flex-col items-center justify-center border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] pt-4 lg:pt-0 lg:pl-4">
            <ProtocolRadarCanvas
              activeCount={activeNegs.length}
              agreedCount={openAgreements.length}
              compact
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 term-stagger-2">
        <div className="term-card p-5 space-y-2.5">
          <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            <span>CONFIGURED AGENTS</span>
            <Bot className="h-3.5 w-3.5 text-[#C6CBD3]" />
          </div>
          <div className="font-mono-tech text-2xl text-[#F2EEE6]">{agents.length}</div>
          <div className="h-1 w-full bg-[#0A0B0F] overflow-hidden">
            <div
              className="h-full bg-[#4D8B84]"
              style={{ width: agents.length > 0 ? "65%" : "0%" }}
            />
          </div>
          <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
            {quota?.usedSlots ?? 0} active on Solana Mainnet
          </div>
        </div>

        <div className="term-card p-5 space-y-2.5">
          <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            <span>PROTOCOL FEE TIER</span>
            <span className="text-[#C6CBD3]">{quota?.tier ?? "BASE"}</span>
          </div>
          <div className="font-mono-tech text-2xl text-[#F2EEE6]">
            {quota ? `${quota.feeBps} bps` : "20 bps"}
          </div>
          <div className="h-1 w-full bg-[#0A0B0F] overflow-hidden">
            <div
              className="h-full bg-[#C6CBD3]"
              style={{ width: quota?.feeBps === 10 ? "100%" : "50%" }}
            />
          </div>
          <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
            Charged strictly on completed fill
          </div>
        </div>

        <div className="term-card p-5 space-y-2.5">
          <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            <span>PENDING NEGOTIATIONS</span>
            <Activity className="h-3.5 w-3.5 text-[#C6CBD3]" />
          </div>
          <div className="font-mono-tech text-2xl text-[#F2EEE6]">{activeNegs.length}</div>
          <div className="h-1 w-full bg-[#0A0B0F] overflow-hidden">
            <div
              className="h-full bg-[#B08D57]"
              style={{
                width:
                  activeNegs.length > 0 || openAgreements.length > 0 ? "75%" : "0%",
              }}
            />
          </div>
          <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
            {openAgreements.length} agreement(s) awaiting signature
          </div>
        </div>

        <div className="term-card p-5 space-y-2.5">
          <div className="flex items-center justify-between font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            <span>CONFIRMED FILLS</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-[#4F8F6B]" />
          </div>
          <div className="font-mono-tech text-2xl text-[#F2EEE6]">{settledTrades.length}</div>
          <div className="h-1 w-full bg-[#0A0B0F] overflow-hidden">
            <div
              className="h-full bg-[#4F8F6B]"
              style={{ width: settledTrades.length > 0 ? "100%" : "0%" }}
            />
          </div>
          <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
            Verified on-chain trade receipts
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 term-stagger-3">
        <section className="term-card p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <h2 className="font-mono-tech text-xs uppercase tracking-[0.18em] text-[#C6CBD3]">
              Open Agreements &amp; Settlement Queue
            </h2>
            <Link
              href="/app/deals"
              className="font-mono-tech text-xs text-[#F2EEE6] hover:underline inline-flex items-center gap-1"
            >
              <span>OTC Deals</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {openAgreements.length === 0 ? (
            <div className="py-8 px-4 border border-dashed border-[var(--border)] bg-[#0A0B0F] text-center space-y-2">
              <p className="font-mono-tech text-[11px] uppercase tracking-wider text-[#C6CBD3]">
                0 Agreements Awaiting Signature
              </p>
              <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
                Deploy a BUY or SELL mandate matching an active network counterparty on Solana
                Mainnet to initiate autonomous negotiation.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {openAgreements.slice(0, 4).map((ag) => (
                <div
                  key={ag.id}
                  className="border border-[#B08D57]/40 bg-[#0A0B0F] p-4 flex items-center justify-between gap-3 hover:border-[#B08D57]/70 transition-colors"
                >
                  <div>
                    <div className="font-mono-tech text-xs text-[#F2EEE6]">
                      {formatTokenUnits(ag.baseQuantityRaw, ag.baseTokenDecimals)}{" "}
                      {ag.baseTokenSymbol} ↔{" "}
                      <span>
                        {formatTokenUnits(ag.quoteGrossRaw, ag.quoteTokenDecimals)}{" "}
                        {ag.quoteTokenSymbol}
                      </span>
                    </div>
                    <div className="font-mono-tech text-[11px] text-[var(--text-muted)] mt-1">
                      Seller Net: {formatTokenUnits(ag.sellerNetRaw, ag.quoteTokenDecimals)}{" "}
                      {ag.quoteTokenSymbol} ({ag.feeBps} bps) · {ag.status}
                    </div>
                  </div>
                  <Link href="/app/deals" className="term-btn-primary px-3.5 py-1.5 text-[11px]">
                    Settle →
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="term-card p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <h2 className="font-mono-tech text-xs uppercase tracking-[0.18em] text-[#C6CBD3]">
              Configured Agents Fleet
            </h2>
            <Link
              href="/app/agents"
              className="font-mono-tech text-xs text-[#F2EEE6] hover:underline inline-flex items-center gap-1"
            >
              <span>Manage Fleet</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {agents.length === 0 ? (
            <div className="py-8 px-4 border border-dashed border-[var(--border)] bg-[#0A0B0F] text-center space-y-3">
              <p className="text-xs text-[var(--text-muted)]">
                No OTC mandates configured on this principal wallet yet.
              </p>
              <Link href="/app/create" className="term-btn-primary px-4 py-2 text-xs">
                <Plus className="h-3.5 w-3.5" />
                <span>Configure First Mandate</span>
              </Link>
            </div>
          ) : (
            <div className="space-y-2.5">
              {[...agents]
                .sort((a, b) => {
                  const liveSet = [
                    "Active",
                    "Matching",
                    "Negotiating",
                    "Agreement Found",
                    "Awaiting Approval",
                    "Settling",
                  ];
                  return (liveSet.includes(a.status) ? 0 : 1) - (liveSet.includes(b.status) ? 0 : 1);
                })
                .slice(0, 5)
                .map((ag) => (
                  <div
                    key={ag.id}
                    className="border border-[var(--border-subtle)] bg-[#0A0B0F] px-4 py-3 flex items-center justify-between text-xs hover:border-[var(--border)] transition-colors"
                  >
                    <div className="flex items-center gap-2.5">
                      <MandateSideBadge side={ag.side} />
                      <span className="font-medium text-[#F2EEE6]">{ag.name}</span>
                    </div>
                    <StatusBadge status={ag.status} />
                  </div>
                ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
