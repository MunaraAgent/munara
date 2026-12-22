import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Coins,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { BRAND } from "@/config/brand";
import { PUBLIC_ENV } from "@/config/env";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { shortenAddress } from "@/lib/tokens";

export const metadata: Metadata = {
  title: `${BRAND.tokenSymbol} Maker Rebates & Protocol Incentives | ${BRAND.name}`,
  description: `Epoch 01 OTC maker incentives, 50% holder settlement fee discounts, and transparent Solana Mainnet treasury fee accounting on ${BRAND.domain}.`,
  openGraph: {
    title: `${BRAND.tokenSymbol} Maker Rebates & Protocol Incentives | ${BRAND.name}`,
    description: `Earn maker rebates and unlock 50% OTC settlement fee discounts (20 bps to 10 bps) across SOL, USDC, JUP, RAY, and SPL block trades on Solana Mainnet.`,
  },
};

export default function RewardsPage() {
  const ca = BRAND.intpContractAddress;
  const treasury = PUBLIC_ENV.treasuryAddress;

  return (
    <div className="min-h-screen flex flex-col bg-[#07080B] text-[#F2EEE6]">
      <SiteHeader />

      <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-8 lg:px-12 py-10 sm:py-16 space-y-12">
        {/* Top Hero Banner */}
        <section className="border border-[#B08D57]/45 bg-[linear-gradient(155deg,#121722_0%,#090B10_100%)] p-7 sm:p-10 space-y-6 shadow-[0_24px_80px_rgba(0,0,0,0.6)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 border border-[#34D399]/45 bg-[#34D399]/10 px-3 py-1 font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[#6EE7B7]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#4ADE80]" />
              <span>EPOCH 01 INCENTIVES · SOLANA MAINNET</span>
            </div>

            <a
              href={`https://solscan.io/account/${treasury}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-mono-tech text-xs text-[#C6CBD3] hover:text-white"
            >
              <span>Treasury {shortenAddress(treasury, 6)} on Solscan</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="max-w-3xl space-y-3">
            <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight text-[#F2EEE6] leading-[1.08]">
              OTC Maker Rebates &amp;{" "}
              <span className="text-[#E2BE84]">{BRAND.tokenSymbol} Fee Alignment.</span>
            </h1>

            <p className="text-sm sm:text-base text-[#C6CBD3]/90 leading-relaxed">
              Every atomic block settlement on {BRAND.name} eliminates AMM price impact while routing
              verifiable protocol fees on Solana Mainnet. Epoch 01 aligns liquidity makers, block
              counterparties, and self-custody {BRAND.tokenSymbol} holders with direct fee reductions
              and governance-steered treasury rebates.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/app/create"
              className="inline-flex items-center gap-2 bg-[#F2EEE6] px-5 py-3 font-mono-tech text-xs font-semibold uppercase tracking-wider text-[#080A0F] hover:bg-white transition-colors"
            >
              <span>Post Maker OTC Mandate</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>

            <Link
              href="/rfq"
              className="inline-flex items-center gap-2 border border-[#B08D57]/60 bg-[#B08D57]/16 px-5 py-3 font-mono-tech text-xs uppercase tracking-wider text-[#F2EEE6] hover:bg-[#B08D57]/26 transition-colors"
            >
              <span>Shareable RFQ Tickets (/rfq)</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>

            <Link
              href="/vote"
              className="inline-flex items-center gap-2 border border-[var(--border)] bg-[#0E121B] px-5 py-3 font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3] hover:text-white transition-colors"
            >
              <span>Steer Epoch 01 Rebates (/vote)</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>

        {/* Three Pillar Architecture */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="border border-[var(--border)] bg-[#0D1016] p-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono-tech text-[11px] uppercase tracking-wider text-[#B08D57]">
                PILLAR 01 · HOLDER FEE TIER
              </span>
              <Coins className="h-4 w-4 text-[#B08D57]" />
            </div>
            <h2 className="text-xl font-medium text-[#F2EEE6]">50% Instant Fee Cut</h2>
            <p className="text-xs leading-relaxed text-[#C6CBD3]">
              Holding {BRAND.intpThresholdHuman}+ {BRAND.tokenSymbol} in your self-custody Solana
              wallet reduces OTC settlement fees from 20 bps (0.20%) to 10 bps (0.10%) and unlocks
              10 concurrent AI negotiation slots with zero lockup.
            </p>
          </div>

          <div className="border border-[var(--border)] bg-[#0D1016] p-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono-tech text-[11px] uppercase tracking-wider text-[#4D8B84]">
                PILLAR 02 · ATOMIC EXECUTION
              </span>
              <Zap className="h-4 w-4 text-[#4D8B84]" />
            </div>
            <h2 className="text-xl font-medium text-[#F2EEE6]">Zero Slippage &amp; Zero MEV</h2>
            <p className="text-xs leading-relaxed text-[#C6CBD3]">
              Block trades settle peer-to-peer in a single co-signed Solana Mainnet transaction.
              Counterparties bypass public AMM pools, sandwich bots, and chart impact completely.
            </p>
          </div>

          <div className="border border-[var(--border)] bg-[#0D1016] p-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono-tech text-[11px] uppercase tracking-wider text-[#6EE7B7]">
                PILLAR 03 · MIP-02 TREASURY ROUTING
              </span>
              <Sparkles className="h-4 w-4 text-[#6EE7B7]" />
            </div>
            <h2 className="text-xl font-medium text-[#F2EEE6]">Verifiable Treasury Ledger</h2>
            <p className="text-xs leading-relaxed text-[#C6CBD3]">
              Protocol settlement fees and 0.20 USDC extra-slot unlocks route directly to the public
              Solana Treasury ({shortenAddress(treasury, 4)}), governed on-chain under proposal
              MIP-02 at /vote.
            </p>
          </div>
        </section>

        {/* Transparent On-Chain Accounting Table */}
        <section className="border border-[var(--border)] bg-[#0C0F15] p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div>
              <div className="font-mono-tech text-[11px] uppercase tracking-[0.18em] text-[#B08D57]">
                PROTOCOL FEE &amp; INCENTIVE SCHEDULE
              </div>
              <h3 className="mt-1 text-xl font-medium text-[#F2EEE6]">
                Deterministic Solana Mainnet Parameters
              </h3>
            </div>
            <ShieldCheck className="h-5 w-5 text-[#4D8B84]" />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono-tech text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3 pr-4">PARAMETER</th>
                  <th className="py-3 px-4">STANDARD PRINCIPAL</th>
                  <th className="py-3 px-4">{BRAND.tokenSymbol} HOLDER (&ge; {BRAND.intpThresholdHuman})</th>
                  <th className="py-3 pl-4 text-right">VERIFICATION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-[#C6CBD3]">
                <tr>
                  <td className="py-3.5 pr-4 text-[#F2EEE6]">Atomic OTC Settlement Fee</td>
                  <td className="py-3.5 px-4">20 bps (0.20%)</td>
                  <td className="py-3.5 px-4 text-[#4ADE80] font-medium">10 bps (0.10%)</td>
                  <td className="py-3.5 pl-4 text-right">Co-Signed Solana Tx</td>
                </tr>
                <tr>
                  <td className="py-3.5 pr-4 text-[#F2EEE6]">Included Concurrent AI Slots</td>
                  <td className="py-3.5 px-4">3 Active Mandates</td>
                  <td className="py-3.5 px-4 text-[#E2BE84] font-medium">10 Active Mandates</td>
                  <td className="py-3.5 pl-4 text-right">Live Solana RPC</td>
                </tr>
                <tr>
                  <td className="py-3.5 pr-4 text-[#F2EEE6]">Cancellation / Expiry Fee</td>
                  <td className="py-3.5 px-4">0.00% ($0)</td>
                  <td className="py-3.5 px-4">0.00% ($0)</td>
                  <td className="py-3.5 pl-4 text-right">Non-Custodial</td>
                </tr>
                <tr>
                  <td className="py-3.5 pr-4 text-[#F2EEE6]">On-Chain Governance Weight</td>
                  <td className="py-3.5 px-4">Observer</td>
                  <td className="py-3.5 px-4 text-[#F2EEE6]">1 {BRAND.tokenSymbol} = 1 Vote</td>
                  <td className="py-3.5 pl-4 text-right">Ed25519 Signature</td>
                </tr>
              </tbody>
            </table>
          </div>

          {ca && BRAND.tokenBuyUrl ? (
            <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 font-mono-tech text-xs">
              <div className="text-[var(--text-muted)]">
                Official {BRAND.tokenSymbol} Mint: <span className="text-[#F2EEE6] select-all">{ca}</span>
              </div>
              <a
                href={BRAND.tokenBuyUrl}
                target="_blank"
                rel="noopener"
                className="inline-flex items-center gap-1.5 border border-[#B08D57] bg-[#B08D57]/20 px-4 py-2 text-[#F2EEE6] uppercase tracking-wider hover:bg-[#B08D57]/30 transition-colors"
              >
                <span>{BRAND.tokenBuyLabel}</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
          ) : null}
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
