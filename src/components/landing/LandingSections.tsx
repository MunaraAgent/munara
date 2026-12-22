"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2, Lock, ShieldAlert, Sliders } from "lucide-react";
import { BRAND } from "@/config/brand";
import { IS_TOKEN_LIVE } from "@/config/token";
import type { RuntimeDiagnostics } from "@/config/env";
import {
  calculateSettlementBreakdown,
  formatTokenUnits,
  minGrossForSellerNet,
  parseTokenUnits,
  validateAgreementConstraints,
} from "@/lib/math";
import type { PublicAgentView } from "@/lib/types";

const SEQUENCE_STAGES = [
  {
    num: "01",
    title: "Intent",
    subtitle: "Private Reservation Mandate",
    detail:
      "A principal defines asset pair, exact full-fill quantity, expiry, strategy, and hard reservation boundary (minimum net receive for sellers or maximum gross spend for buyers). Private thresholds remain strictly isolated per owner account.",
    invariant: "limit_quote_raw isolated to owner_user_id; zero token custody.",
  },
  {
    num: "02",
    title: "Discovery",
    subtitle: "Deterministic Counterparty Pairing",
    detail:
      "The matching engine evaluates complementary BUY and SELL intents across identical Solana SPL mints and quantities, verifying counterparty eligibility, non-expiry, and reservation compatibility while blocking self-matching.",
    invariant: "seller_user_id != buyer_user_id && buyerMaxGross >= minGrossForSellerNet.",
  },
  {
    num: "03",
    title: "Negotiation",
    subtitle: "Bounded Structured Concession",
    detail:
      "Counterparty agents exchange structured offers and counteroffers over capped rounds. Optional LLM reasoning proposes quotes, while trusted deterministic code rejects any proposal violating either principal's private limit.",
    invariant: "Capped rounds (<= 5 default) · Strict JSON schema · Zero private limit leakage.",
  },
  {
    num: "04",
    title: "Agreement",
    subtitle: "Fee-Aware Principal Authorization",
    detail:
      "Upon convergence, Munara snapshots exact gross quote, basis-point fee (20 bps standard or 10 bps verified partner tier), and seller net proceeds. An agreement transfers nothing until both principals explicitly sign.",
    invariant: "sellerNet = grossQuote - floor(grossQuote * feeBps / 10_000) >= sellerMinNet.",
  },
  {
    num: "05",
    title: "Settlement",
    subtitle: "Atomic Co-Signed Solana Swap",
    detail:
      "Seller signs leg 1 of a single atomic Solana transaction and Buyer co-signs leg 2 to broadcast on Solana Mainnet: base tokens route to Buyer, net proceeds route to Seller, and protocol fee routes to Treasury in one slot.",
    invariant: "MAX_FEE_BPS = 50 hard cap · Fee charged strictly on fulfilled settlement.",
  },
] as const;

export function LandingSections() {
  const [activeStage, setActiveStage] = useState(0);

  const [demoSellerMinNet, setDemoSellerMinNet] = useState("9200");
  const [demoBuyerMaxGross, setDemoBuyerMaxGross] = useState("9600");
  const [demoHolderDiscount, setDemoHolderDiscount] = useState(false);
  const [demoStep, setDemoStep] = useState(3);

  const [networkAgents, setNetworkAgents] = useState<PublicAgentView[]>([]);
  const [networkLinks, setNetworkLinks] = useState<
    Array<{
      id: string;
      sellerAgentId: string;
      buyerAgentId: string;
      pair: string;
      currentRound: number;
      maxRounds: number;
      status: string;
    }>
  >([]);
  const [diagnostics, setDiagnostics] = useState<RuntimeDiagnostics | null>(null);
  const [networkLoaded, setNetworkLoaded] = useState(false);

  const [calcGross, setCalcGross] = useState("25000");
  const [calcSellerFloor, setCalcSellerFloor] = useState("24950");
  const [calcTierBps, setCalcTierBps] = useState<20 | 10>(20);

  useEffect(() => {
    fetch("/api/network", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        setNetworkAgents(d.agents ?? []);
        setNetworkLinks(d.activeNegotiationLinks ?? []);
        setDiagnostics(d.diagnostics ?? null);
      })
      .catch(() => {})
      .finally(() => setNetworkLoaded(true));
  }, []);

  const demoComputed = useMemo(() => {
    const feeBps = demoHolderDiscount ? 10 : 20;
    try {
      const sMin = parseTokenUnits(demoSellerMinNet || "0", 6);
      const bMax = parseTokenUnits(demoBuyerMaxGross || "0", 6);
      if (sMin <= 0n || bMax <= 0n) return null;

      const minRequiredGross = minGrossForSellerNet(sMin, feeBps);
      const compatible = bMax >= minRequiredGross;
      const sellerOpen = minRequiredGross + (minRequiredGross * 600n) / 10_000n;
      const buyerCounter = bMax - (bMax * 450n) / 10_000n;
      const clearingGross = compatible ? (minRequiredGross + bMax) / 2n : sellerOpen;
      const check = validateAgreementConstraints({
        quoteGross: clearingGross,
        feeBps,
        sellerMinNet: sMin,
        buyerMaxGross: bMax,
      });
      return {
        feeBps,
        sMin,
        bMax,
        minRequiredGross,
        compatible,
        sellerOpen,
        buyerCounter: buyerCounter > 0n ? buyerCounter : 1n,
        clearingGross,
        check,
      };
    } catch {
      return null;
    }
  }, [demoSellerMinNet, demoBuyerMaxGross, demoHolderDiscount]);

  const calcResult = useMemo(() => {
    try {
      const gross = parseTokenUnits(calcGross || "0", 6);
      const floor = parseTokenUnits(calcSellerFloor || "0", 6);
      if (gross <= 0n || floor <= 0n) return null;
      const bd = calculateSettlementBreakdown(gross, calcTierBps);
      const minGross = minGrossForSellerNet(floor, calcTierBps);
      return {
        bd,
        minGross,
        passesFloor: bd.sellerNet >= floor,
      };
    } catch {
      return null;
    }
  }, [calcGross, calcSellerFloor, calcTierBps]);

  return (
    <div className="bg-[var(--background)] text-[var(--text-primary)]">
      {/* 02 · PROTOCOL PHILOSOPHY */}
      <section
        id="protocol"
        className="border-b border-[var(--border-subtle)] py-24 sm:py-32"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            <div className="lg:col-span-4 space-y-3">
              <p className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[var(--text-muted)]">
                02 // PROTOCOL PHILOSOPHY
              </p>
              <div className="h-px w-16 bg-[var(--border)]" />
              <p className="font-mono-tech text-xs text-[var(--text-muted)] leading-relaxed">
                CORVID ARCHETYPE: <em>Munara</em> · SILENT SCOUT, SIGNAL RELAY, CONVERGENCE OF INTENT.
              </p>
            </div>

            <div className="lg:col-span-8 space-y-10">
              <h2 className="text-3xl sm:text-5xl font-medium tracking-[-0.03em] leading-[1.06]">
                Negotiation is becoming autonomous.
                <span className="block text-[var(--text-muted)] mt-2">
                  Custody and authorization remain human.
                </span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 border-t border-[var(--border-subtle)] pt-8 text-sm leading-relaxed text-[var(--text-secondary)]">
                <p>
                  Block-size Solana trades suffer from public mempool signalling and AMM pool
                  price impact, while traditional OTC desks rely on manual chat rooms and
                  opaque brokers. {BRAND.name} introduces an autonomous negotiation layer where
                  software agents discover counterparties and converge on price continuously.
                </p>
                <p>
                  Crucially, {BRAND.name} separates <strong>communication</strong> from{" "}
                  <strong>execution</strong>. Agents propose and evaluate terms inside strict
                  server-enforced bounds, never hold private keys, and never touch funds.
                  Assets move only when both principals co-sign an atomic Solana swap.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 03 · HOW IT WORKS */}
      <section className="border-b border-[var(--border-subtle)] bg-[var(--background-secondary)] py-24 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[var(--text-muted)]">
                03 // EXECUTION SEQUENCE
              </p>
              <h2 className="mt-2 text-2xl sm:text-4xl font-medium tracking-tight">
                Intent → Discovery → Negotiation → Agreement → Settlement
              </h2>
            </div>
            <span className="font-mono-tech text-xs text-[var(--text-muted)]">
              SELECT STAGE TO INSPECT PROTOCOL INVARIANT
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 border border-[var(--border)] bg-[var(--background)]">
            <div className="lg:col-span-5 divide-y divide-[var(--border-subtle)] border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)]">
              {SEQUENCE_STAGES.map((st, idx) => {
                const selected = idx === activeStage;
                return (
                  <button
                    key={st.num}
                    type="button"
                    onClick={() => setActiveStage(idx)}
                    className={`w-full px-6 py-5 text-left transition-colors flex items-center justify-between ${
                      selected
                        ? "bg-[var(--surface)] text-[var(--text-primary)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <span
                        className={`font-mono-tech text-xs ${
                          selected ? "text-[var(--accent-teal)]" : "text-[var(--text-muted)]"
                        }`}
                      >
                        {st.num}
                      </span>
                      <div>
                        <div className="text-base font-medium">{st.title}</div>
                        <div className="text-xs text-[var(--text-muted)]">{st.subtitle}</div>
                      </div>
                    </div>
                    <span
                      className={`h-2 w-2 ${
                        selected ? "bg-[var(--accent-teal)]" : "bg-[var(--border)]"
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-7 p-8 sm:p-10 flex flex-col justify-between space-y-8">
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tech text-xs uppercase tracking-[0.2em] text-[var(--accent-teal)]">
                    STAGE {SEQUENCE_STAGES[activeStage].num} //{" "}
                    {SEQUENCE_STAGES[activeStage].title.toUpperCase()}
                  </span>
                  <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                    DETERMINISTIC STATE TRANSITION
                  </span>
                </div>

                <h3 className="text-2xl sm:text-3xl font-medium">
                  {SEQUENCE_STAGES[activeStage].subtitle}
                </h3>

                <p className="text-base leading-relaxed text-[var(--text-secondary)]">
                  {SEQUENCE_STAGES[activeStage].detail}
                </p>
              </div>

              <div className="space-y-4 border-t border-[var(--border-subtle)] pt-6">
                <div className="flex items-center gap-2">
                  {SEQUENCE_STAGES.map((s, idx) => (
                    <div
                      key={s.num}
                      className={`h-1.5 flex-1 transition-colors ${
                        idx <= activeStage
                          ? "bg-[var(--accent-silver)]"
                          : "bg-[var(--surface-elevated)]"
                      }`}
                    />
                  ))}
                </div>
                <div className="border border-[var(--border-subtle)] bg-[var(--background-secondary)] px-4 py-3 font-mono-tech text-xs text-[var(--accent-silver)]">
                  INVARIANT: {SEQUENCE_STAGES[activeStage].invariant}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 04 · AUTONOMOUS COUNTERPARTIES */}
      <section className="border-b border-[var(--border-subtle)] py-24 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 border border-[var(--accent-gold)]/50 bg-[var(--accent-gold)]/10 px-2.5 py-1 font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[var(--accent-gold)] mb-3">
                INTERACTIVE PROTOCOL WALKTHROUGH · SOLANA MAINNET
              </div>
              <h2 className="text-2xl sm:text-4xl font-medium tracking-tight">
                Autonomous Counterparties &amp; Net-Floor Validation
              </h2>
            </div>
            <p className="max-w-md text-xs text-[var(--text-muted)] leading-relaxed">
              Adjust both principals&apos; private reservation limits below to inspect how
              deterministic code validates offers, protocol fees, and seller net proceeds before
              any Solana wallet signature is requested.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 border border-[var(--border)] bg-[var(--background-secondary)] p-6 space-y-5">
              <div className="flex items-center gap-2 font-mono-tech text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                <Sliders className="h-3.5 w-3.5 text-[var(--accent-teal)]" />
                <span>Counterparty Parameters (50 SOL)</span>
              </div>

              <div>
                <label className="block font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Seller Minimum NET Receive (USDC)
                </label>
                <input
                  type="text"
                  value={demoSellerMinNet}
                  onChange={(e) => setDemoSellerMinNet(e.target.value)}
                  aria-label="Demo Seller Minimum Net Receive"
                  className="w-full border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono-tech text-sm text-[var(--text-primary)]"
                />
                <span className="mt-1 block font-mono-tech text-[10px] text-[var(--text-muted)]">
                  Private to Seller · Must be satisfied AFTER settlement fee
                </span>
              </div>

              <div>
                <label className="block font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Buyer Maximum GROSS Spend (USDC)
                </label>
                <input
                  type="text"
                  value={demoBuyerMaxGross}
                  onChange={(e) => setDemoBuyerMaxGross(e.target.value)}
                  aria-label="Demo Buyer Maximum Gross Spend"
                  className="w-full border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono-tech text-sm text-[var(--text-primary)]"
                />
                <span className="mt-1 block font-mono-tech text-[10px] text-[var(--text-muted)]">
                  Private to Buyer · Hard spend ceiling
                </span>
              </div>

              <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between">
                <span className="text-xs text-[var(--text-secondary)]">
                  Seller {BRAND.tokenSymbol} Holder Tier (10 bps)
                </span>
                <button
                  type="button"
                  onClick={() => setDemoHolderDiscount((v) => !v)}
                  className={`border px-3 py-1 font-mono-tech text-xs ${
                    demoHolderDiscount
                      ? "border-[var(--accent-gold)] bg-[var(--accent-gold)]/15 text-[var(--accent-gold)]"
                      : "border-[var(--border)] bg-[var(--background)] text-[var(--text-muted)]"
                  }`}
                >
                  {demoHolderDiscount ? "10 BPS ACTIVE" : "20 BPS BASE"}
                </button>
              </div>

              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                <span className="block font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Step Walkthrough
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 2, 3, 4].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setDemoStep(s)}
                      className={`py-1.5 font-mono-tech text-xs border ${
                        demoStep >= s
                          ? "border-[var(--accent-teal)] bg-[var(--accent-teal)]/15 text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] text-[var(--text-muted)]"
                      }`}
                    >
                      0{s}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                <span className="font-mono-tech text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                  PROTOCOL TRACE · PAIR: SOL / USDC
                </span>
                <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                  SOLANA MAINNET · 400MS FINALITY
                </span>
              </div>

              {!demoComputed ? (
                <p className="font-mono-tech text-xs text-[var(--warning)] py-8">
                  Enter valid positive numeric USDC thresholds to inspect deterministic trace.
                </p>
              ) : (
                <div className="space-y-3 font-mono-tech text-xs">
                  <div className="border border-[var(--border-subtle)] bg-[var(--background-secondary)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="text-[var(--accent-silver)]">
                        01 · OFFER_SUBMITTED (SELLER)
                      </span>
                      <p className="text-[var(--text-muted)] mt-0.5 font-sans text-xs">
                        Seller opens above net-adjusted floor (
                        {formatTokenUnits(demoComputed.minRequiredGross, 6)} USDC min gross
                        required).
                      </p>
                    </div>
                    <span className="text-[var(--text-primary)]">
                      {formatTokenUnits(demoComputed.sellerOpen, 6)} USDC
                    </span>
                  </div>

                  {demoStep >= 2 && (
                    <div className="border border-[var(--border-subtle)] bg-[var(--background-secondary)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="text-[var(--info)]">02 · COUNTEROFFER (BUYER)</span>
                        <p className="text-[var(--text-muted)] mt-0.5 font-sans text-xs">
                          Buyer counters along concession schedule without exposing private ceiling.
                        </p>
                      </div>
                      <span className="text-[var(--text-primary)]">
                        {formatTokenUnits(demoComputed.buyerCounter, 6)} USDC
                      </span>
                    </div>
                  )}

                  {demoStep >= 3 && (
                    <div
                      className={`border p-3.5 space-y-2 ${
                        demoComputed.check.valid
                          ? "border-[var(--accent-teal)]/50 bg-[var(--accent-teal)]/10"
                          : "border-[var(--error)]/60 bg-[var(--error)]/10"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="uppercase tracking-wider">
                          03 · CONSTRAINTS_VERIFIED &amp; FEE_CALCULATED
                        </span>
                        {demoComputed.check.valid ? (
                          <span className="inline-flex items-center gap-1 text-[var(--success)]">
                            <CheckCircle2 className="h-3.5 w-3.5" /> VALIDATED
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#E59898]">
                            <ShieldAlert className="h-3.5 w-3.5" /> REJECTED (
                            {demoComputed.check.reason})
                          </span>
                        )}
                      </div>
                      {demoComputed.check.breakdown && (
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border-subtle)] text-[11px]">
                          <div>
                            <div className="text-[var(--text-muted)]">GROSS QUOTE</div>
                            <div className="text-[var(--text-primary)]">
                              {formatTokenUnits(demoComputed.check.breakdown.grossQuote, 6)} USDC
                            </div>
                          </div>
                          <div>
                            <div className="text-[var(--text-muted)]">
                              FEE ({demoComputed.feeBps} BPS)
                            </div>
                            <div className="text-[var(--accent-gold)]">
                              {formatTokenUnits(demoComputed.check.breakdown.protocolFee, 6)} USDC
                            </div>
                          </div>
                          <div>
                            <div className="text-[var(--text-muted)]">SELLER NET</div>
                            <div className="text-[var(--text-primary)]">
                              {formatTokenUnits(demoComputed.check.breakdown.sellerNet, 6)} USDC
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {demoStep >= 4 && demoComputed.check.valid && (
                    <div className="border border-[var(--accent-gold)]/50 bg-[var(--background)] p-3.5 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <Lock className="h-4 w-4 text-[var(--accent-gold)]" />
                        <span>
                          04 · AWAITING CO-SIGNATURE: Principals review exact net/gross &amp;
                          co-sign atomic Solana Mainnet swap in `/app`.
                        </span>
                      </div>
                      <Link
                        href="/app/create"
                        className="shrink-0 text-[var(--accent-teal)] hover:underline ml-3"
                      >
                        Run Real Agent →
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 05 · THE NETWORK */}
      <section
        id="network"
        className="border-b border-[var(--border-subtle)] bg-[var(--background-secondary)] py-24 sm:py-28"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[var(--text-muted)]">
                05 // LIVE AGENT TOPOLOGY
              </p>
              <h2 className="mt-2 text-2xl sm:text-4xl font-medium tracking-tight">
                The Network
              </h2>
            </div>
            <div className="font-mono-tech text-xs text-[var(--text-muted)] flex items-center gap-3">
              <span>
                SOURCE:{" "}
                {diagnostics?.dataProvider === "supabase"
                  ? "SUPABASE POSTGRESQL"
                  : "SOLANA MAINNET · CLOUDFLARE D1 EDGE"}
              </span>
              <Link
                href="/app/network"
                className="border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[var(--text-primary)] hover:border-[var(--accent-silver)] inline-flex items-center gap-1"
              >
                <span>Open Network View</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {!networkLoaded ? (
            <div className="border border-[var(--border)] bg-[var(--background)] p-12 text-center font-mono-tech text-xs text-[var(--text-muted)]">
              QUERYING REGISTERED PUBLIC INTENTS…
            </div>
          ) : networkAgents.length === 0 ? (
            <div className="border border-[var(--border)] bg-[var(--background)] p-12 sm:p-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-3">
                <span className="font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
                  HONEST NETWORK STATE · 0 ACTIVE PUBLIC AGENTS
                </span>
                <h3 className="text-xl sm:text-2xl font-medium">
                  No active public OTC mandates are currently open in this store.
                </h3>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed max-w-xl">
                  {BRAND.name} never fabricates live orderflow, synthetic counterparties, or
                  historical settlement volume. Deploy a Buyer or Seller agent in the Terminal to
                  populate the live Solana OTC topology.
                </p>
              </div>
              <div className="lg:col-span-5 lg:text-right">
                <Link
                  href="/app/create"
                  className="inline-flex items-center gap-2 border border-[var(--accent-silver)] bg-[var(--surface)] px-5 py-3 font-mono-tech text-xs uppercase tracking-[0.18em] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors"
                >
                  <span>Deploy First Mandate</span>
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          ) : (
            <div className="border border-[var(--border)] bg-[var(--background)] p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4 font-mono-tech text-xs">
                <span>PUBLIC ACTIVE AGENTS: {networkAgents.length}</span>
                <span>ACTIVE NEGOTIATION LINKS: {networkLinks.length}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {networkAgents.slice(0, 6).map((ag) => (
                  <div
                    key={ag.id}
                    className="border border-[var(--border-subtle)] bg-[var(--surface)] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between font-mono-tech text-[11px]">
                      <span
                        className={
                          ag.side === "SELL"
                            ? "text-[var(--accent-gold)]"
                            : "text-[var(--accent-teal)]"
                        }
                      >
                        {ag.side}
                      </span>
                      <span className="text-[var(--text-muted)]">{ag.status}</span>
                    </div>
                    <div className="font-medium text-sm">{ag.name}</div>
                    <div className="font-mono-tech text-xs text-[var(--text-secondary)]">
                      {formatTokenUnits(ag.quantityRaw, ag.baseTokenDecimals)}{" "}
                      {ag.baseTokenSymbol} / {ag.quoteTokenSymbol}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 06 · TERMINAL PREVIEW */}
      <section className="border-b border-[var(--border-subtle)] py-24 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5 space-y-5">
            <p className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[var(--text-muted)]">
              06 // TERMINAL PRECISION &amp; FEE SCHEDULE
            </p>
            <h2 className="text-2xl sm:text-4xl font-medium tracking-tight">
              Exact basis-point math. Net-of-fee guarantees.
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
              Every quote in the {BRAND.name} Terminal is evaluated in integer base units
              (`bigint`). Protocol settlement fees (`20 bps` standard, `10 bps` verified{" "}
              {IS_TOKEN_LIVE ? `${BRAND.tokenSymbol} holder` : "partner tier"}, `50 bps` immutable protocol cap) are deducted strictly on
              completed on-chain fulfillment, never on failed negotiations or cancelled orders.
            </p>
            {IS_TOKEN_LIVE && BRAND.intpContractAddress ? (
              <div
                id="utility-settlement-card"
                className="border border-[#B08D57]/40 bg-[#11141A] p-4 space-y-2.5"
              >
                <div className="font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[#B08D57]">
                  {BRAND.tokenSymbol} LIVE ON SOLANA MAINNET
                </div>
                <code className="block font-mono-tech text-xs text-[#F2EEE6] select-all break-all">
                  {BRAND.intpContractAddress}
                </code>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={BRAND.tokenExplorerUrl}
                    target="_blank"
                    rel="noopener"
                    className="border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Solscan ↗
                  </a>
                  {BRAND.tokenBuyUrl ? (
                    <a
                      href={BRAND.tokenBuyUrl}
                      target="_blank"
                      rel="noopener"
                      className="bg-[#B08D57] hover:bg-[#C39E64] px-3.5 py-1.5 font-mono-tech text-[11px] font-semibold uppercase tracking-[0.16em] text-[#0A0B0F]"
                    >
                      {BRAND.tokenBuyLabel} ↗
                    </a>
                  ) : null}
                </div>
              </div>
            ) : (
              <div id="utility-settlement-card" className="hidden" />
            )}
            <Link
              href="/app"
              className="inline-flex items-center gap-2 border border-[var(--border)] bg-[var(--surface)] px-5 py-3 font-mono-tech text-xs uppercase tracking-[0.18em] text-[var(--text-primary)] hover:border-[var(--accent-teal)] transition-colors"
            >
              <span>Enter OTC Terminal</span>
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="lg:col-span-7 border border-[var(--border)] bg-[var(--background-secondary)] p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
              <span className="font-mono-tech text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                LIVE SETTLEMENT CALCULATOR (BIGINT · 6 DECIMALS USDC)
              </span>
              <div className="flex gap-1.5 font-mono-tech text-[11px]">
                <button
                  type="button"
                  onClick={() => setCalcTierBps(20)}
                  className={`px-2.5 py-1 border ${
                    calcTierBps === 20
                      ? "border-[var(--accent-silver)] text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] text-[var(--text-muted)]"
                  }`}
                >
                  20 BPS BASE
                </button>
                <button
                  type="button"
                  onClick={() => setCalcTierBps(10)}
                  className={`px-2.5 py-1 border ${
                    calcTierBps === 10
                      ? "border-[var(--accent-gold)] text-[var(--accent-gold)]"
                      : "border-[var(--border-subtle)] text-[var(--text-muted)]"
                  }`}
                >
                  10 BPS {BRAND.tokenSymbol}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Proposed Gross Settlement (USDC)
                </label>
                <input
                  type="text"
                  value={calcGross}
                  onChange={(e) => setCalcGross(e.target.value)}
                  aria-label="Proposed Gross Settlement"
                  className="w-full border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono-tech text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
                  Seller Required Net Minimum (USDC)
                </label>
                <input
                  type="text"
                  value={calcSellerFloor}
                  onChange={(e) => setCalcSellerFloor(e.target.value)}
                  aria-label="Seller Required Net Minimum"
                  className="w-full border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono-tech text-sm text-[var(--text-primary)]"
                />
              </div>
            </div>

            {calcResult && (
              <div className="border border-[var(--border-subtle)] bg-[var(--surface)] p-4 space-y-3 font-mono-tech text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Buyer Transfers (Gross):</span>
                  <span>{formatTokenUnits(calcResult.bd.grossQuote, 6)} USDC</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">
                    Protocol Treasury Fee ({calcTierBps} bps):
                  </span>
                  <span className="text-[var(--accent-gold)]">
                    {formatTokenUnits(calcResult.bd.protocolFee, 6)} USDC
                  </span>
                </div>
                <div className="flex justify-between border-t border-[var(--border-subtle)] pt-2">
                  <span className="text-[var(--text-secondary)]">Seller Net Proceeds:</span>
                  <span className="text-sm text-[var(--text-primary)]">
                    {formatTokenUnits(calcResult.bd.sellerNet, 6)} USDC
                  </span>
                </div>
                <div className="flex justify-between pt-1 text-[11px]">
                  <span className="text-[var(--text-muted)]">Minimum Gross Needed for Floor:</span>
                  <span
                    className={
                      calcResult.passesFloor ? "text-[var(--success)]" : "text-[#E59898]"
                    }
                  >
                    {formatTokenUnits(calcResult.minGross, 6)} USDC (
                    {calcResult.passesFloor ? "NET FLOOR SATISFIED" : "REJECTED BY NET FLOOR"})
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 07 · PROTOCOL ARCHITECTURE */}
      <section className="border-b border-[var(--border-subtle)] bg-[var(--background-secondary)] py-24 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-12">
          <div>
            <p className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[var(--text-muted)]">
              07 // SYSTEM ARCHITECTURE
            </p>
            <h2 className="mt-2 text-2xl sm:text-4xl font-medium tracking-tight">
              Separation of Proposal, Validation, and Custody
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 border border-[var(--border)] bg-[var(--background)] divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)]">
            {[
              {
                layer: "LAYER 01 · PRIVATE STATE",
                title: "Isolated Mandates",
                body: "Principal reservation thresholds remain strictly isolated per owner wallet while public discovery broadcasts only the Solana SPL asset pair and full-fill size.",
              },
              {
                layer: "LAYER 02 · WORKER ENGINE",
                title: "Deterministic Matcher",
                body: "Continuous orchestration service pairs complementary Solana SPL intents without browser uptime, preventing self-matching, duplicate sessions, and expired mandates.",
              },
              {
                layer: "LAYER 03 · BOUNDED REASONING",
                title: "Concession & Clamp",
                body: "Counteroffer proposals converge across capped rounds behind strict JSON schemas and deterministic integer base-unit limit clamps.",
              },
              {
                layer: "LAYER 04 · ON-CHAIN SETTLEMENT",
                title: "Atomic Co-Signed Swap",
                body: `Non-custodial settlement on Solana Mainnet verifies ${BRAND.tokenSymbol} holder discounts via RPC, enforces seller post-fee net minimums, and settles atomically in one slot.`,
              },
            ].map((item) => (
              <div key={item.layer} className="p-6 sm:p-7 space-y-3">
                <div className="font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[var(--accent-teal)]">
                  {item.layer}
                </div>
                <h3 className="text-lg font-medium text-[var(--text-primary)]">{item.title}</h3>
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 08 · FINAL STATEMENT */}
      <section className="py-28 sm:py-36 bg-[var(--background)] arch-grid">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 text-center space-y-8">
          <p className="font-mono-tech text-xs uppercase tracking-[0.28em] text-[var(--text-muted)]">
            {BRAND.supportingLines[1]}
          </p>
          <h2 className="text-4xl sm:text-6xl font-medium tracking-[-0.035em] text-[var(--text-primary)]">
            {BRAND.tagline}
          </h2>
          <div className="pt-4 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/app"
              className="border border-[var(--accent-silver)] bg-[var(--surface)] px-7 py-3.5 font-mono-tech text-xs uppercase tracking-[0.2em] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors inline-flex items-center gap-2"
            >
              <span>Launch Terminal</span>
              <ArrowUpRight className="h-4 w-4" />
            </Link>
            <Link
              href="/docs"
              className="border border-[var(--border)] bg-[var(--background-secondary)] px-7 py-3.5 font-mono-tech text-xs uppercase tracking-[0.2em] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              Read Protocol Spec
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
