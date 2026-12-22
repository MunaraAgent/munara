"use client";

import React from "react";
import Link from "next/link";
import { BRAND } from "@/config/brand";
import { SOLANA_MAINNET_DEFAULTS } from "@/config/env";
import {
  StatusBadge,
  TerminalSectionHeader,
} from "@/components/terminal/TerminalPrimitives";
import { useTerminalWorkspace } from "@/providers/TerminalProvider";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";

export default function SettingsPage() {
  const { authenticated, user, diagnostics, signOut, setWalletModalOpen } =
    useMunaraAuth();
  const { workspace } = useTerminalWorkspace();

  const diag = workspace?.diagnostics ?? diagnostics;

  const matrix = [
    {
      name: "Data Persistence Layer",
      status:
        diag?.dataProvider === "supabase"
          ? "LIVE SUPABASE POSTGRESQL"
          : "CLOUDFLARE D1 EDGE STORE",
      tone: "active" as const,
      note: "Persistent relational database storing signed SIWS sessions, private mandates, multi-round negotiations, and settlement receipts.",
    },
    {
      name: "Negotiation Proposal Engine",
      status: diag?.openRouterConfigured
        ? "OPENROUTER + DETERMINISTIC CLAMP"
        : "DETERMINISTIC ENGINE",
      tone: "active" as const,
      note: "Autonomous counteroffer proposals strictly bounded by deterministic bigint reservation limits.",
    },
    {
      name: "Solana Mainnet RPC",
      status: diag?.chainLabel || "Solana Mainnet (mainnet-beta)",
      tone: "active" as const,
      note: `Connected to ${SOLANA_MAINNET_DEFAULTS.rpcUrl} (mainnet-beta · 400ms slot finality).`,
    },
    {
      name: "On-Chain Settlement Layer",
      status: "ACTIVE ON SOLANA",
      tone: "active" as const,
      note: "Verified non-custodial co-signed Native SOL & SPL / Token-2022 OTC settlement on Solana Mainnet (see Technical Spec for wire details).",
      link: "/docs#deployed-contracts",
    },
    {
      name: `${BRAND.tokenSymbol} Token Eligibility Reader`,
      status:
        diag?.intpTokenConfigured || Boolean(BRAND.intpContractAddress)
          ? "LIVE SPL BALANCE CHECK"
          : "STANDARD 20 BPS TIER",
      tone:
        diag?.intpTokenConfigured || Boolean(BRAND.intpContractAddress)
          ? ("active" as const)
          : ("neutral" as const),
      note: BRAND.intpContractAddress
        ? `Queries ${BRAND.tokenSymbol} (${BRAND.intpContractAddress}) on Solana Mainnet RPC on sign-in. Base tier: 20 bps · Holder tier (>= 10,000 ${BRAND.tokenCode}): 10 bps.`
        : "Queries Solana Mainnet RPC on sign-in. Standard 20 bps OTC settlement fee and 3 concurrent active agent slots enabled.",
    },
  ];

  return (
    <div className="space-y-8 max-w-4xl">
      <TerminalSectionHeader
        kicker="RUNTIME CONFIGURATION & ON-CHAIN DIAGNOSTICS"
        title="Settings"
      />

      <section className="term-card p-6 space-y-4">
        <h2 className="font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3]">
          Principal Session
        </h2>
        {authenticated && user ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 font-mono-tech text-xs">
              <div className="text-[#F2EEE6] break-all">{user.walletAddress}</div>
              <div className="text-[var(--text-muted)]">
                Auth Mode: Ed25519 SIWS · Solana Mainnet (mainnet-beta)
              </div>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="border border-[var(--border)] bg-[#0A0B0F] px-4 py-2 font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3] hover:border-[var(--error)] hover:text-[#E6C5C5] transition-colors"
            >
              Sign Out &amp; Revoke Session
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[var(--text-muted)]">No active SIWS session.</span>
            <button
              type="button"
              onClick={() => setWalletModalOpen(true)}
              className="term-btn-primary px-4 py-2"
            >
              <span>Connect Wallet →</span>
            </button>
          </div>
        )}
      </section>

      <section className="space-y-3 term-stagger-2">
        <h2 className="font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3]">
          Solana Mainnet Integration Matrix
        </h2>
        <div className="term-card divide-y divide-[var(--border-subtle)]">
          {matrix.map((row) => (
            <div key={row.name} className="p-5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-[#F2EEE6]">{row.name}</span>
                <StatusBadge status={row.status} tone={row.tone} />
              </div>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">{row.note}</p>
              {row.link && (
                <Link
                  href={row.link}
                  className="inline-flex items-center gap-1 font-mono-tech text-[11px] text-[#F2EEE6] hover:underline pt-0.5"
                >
                  <span>View Technical Reference →</span>
                </Link>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
