"use client";

import React from "react";
import { Lock } from "lucide-react";
import { useTerminalWorkspace } from "@/providers/TerminalProvider";

/**
 * Semantic status classification adhering strictly to the Munara palette:
 * - active: Muted Teal (#4D8B84), reserved exclusively for active agent/discovery states
 * - pending: Muted Gold (#B08D57), reserved exclusively for pending negotiations & awaiting settlement signatures
 * - success: Restrained Green (#4F8F6B), reserved exclusively for settled/confirmed outcomes
 * - error: Muted Red (#A65252), reserved exclusively for errors/rejected states
 * - neutral: Mercury Silver (#C6CBD3), drafts, paused, cancelled, expired, or informational tags
 */
export type SemanticTone = "active" | "pending" | "success" | "error" | "neutral";

export function resolveStatusTone(status: string): SemanticTone {
  const s = status.trim();
  if (["Active", "Matching", "LIVE", "ONLINE"].includes(s)) {
    return "active";
  }
  if (
    [
      "Negotiating",
      "Agreement Found",
      "Awaiting Approval",
      "AwaitingApproval",
      "ApprovedForEscrow",
      "PendingEscrow",
      "Escrowed",
      "Settling",
      "Agreed",
      "PENDING",
    ].includes(s)
  ) {
    return "pending";
  }
  if (["Completed", "Fulfilled", "Settled", "CONFIRMED"].includes(s)) {
    return "success";
  }
  if (["Rejected", "Failed", "ERROR"].includes(s)) {
    return "error";
  }
  return "neutral";
}

/**
 * Accessible status badge using distinct geometric glyphs + text labels
 * so status meaning never relies on color alone.
 */
export function StatusBadge({
  status,
  label,
  tone: explicitTone,
}: {
  status: string;
  label?: string;
  tone?: SemanticTone;
}) {
  const tone = explicitTone ?? resolveStatusTone(status);
  const text = label ?? status;

  if (tone === "active") {
    return (
      <span className="inline-flex items-center gap-1.5 border border-[#4D8B84]/45 bg-[#11141A] px-2.5 py-0.5 font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[#F2EEE6]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#4D8B84]" aria-hidden="true" />
        <span>{text}</span>
      </span>
    );
  }

  if (tone === "pending") {
    return (
      <span className="inline-flex items-center gap-1.5 border border-[#B08D57]/45 bg-[#11141A] px-2.5 py-0.5 font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[#F2EEE6]">
        <span
          className="inline-block h-1.5 w-1.5 rotate-45 bg-[#B08D57]"
          aria-hidden="true"
        />
        <span>{text}</span>
      </span>
    );
  }

  if (tone === "success") {
    return (
      <span className="inline-flex items-center gap-1.5 border border-[#4F8F6B]/45 bg-[#11141A] px-2.5 py-0.5 font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[#F2EEE6]">
        <span className="text-[#4F8F6B] leading-none" aria-hidden="true">
          ✓
        </span>
        <span>{text}</span>
      </span>
    );
  }

  if (tone === "error") {
    return (
      <span className="inline-flex items-center gap-1.5 border border-[#A65252]/50 bg-[#11141A] px-2.5 py-0.5 font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[#E6C5C5]">
        <span className="text-[#A65252] leading-none" aria-hidden="true">
          ✕
        </span>
        <span>{text}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 border border-[#C6CBD3]/20 bg-[#11141A] px-2.5 py-0.5 font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[#C6CBD3]">
      <span className="text-[#8A919E] leading-none" aria-hidden="true">
        ·
      </span>
      <span>{text}</span>
    </span>
  );
}

/**
 * Monochromatic institutional mandate side tag (`SELL` vs `BUY`)
 * avoiding retail green/orange exchange clichés via directional glyphs & surface contrast.
 */
export function MandateSideBadge({ side }: { side: "SELL" | "BUY" | string }) {
  if (side === "SELL") {
    return (
      <span className="inline-flex items-center gap-1 border border-[#C6CBD3]/35 bg-[#171C24] px-2 py-0.5 font-mono-tech text-[10px] font-medium uppercase tracking-[0.16em] text-[#F2EEE6]">
        <span className="text-[#C6CBD3]" aria-hidden="true">
          ↑
        </span>
        <span>SELL</span>
      </span>
    );
  }

  if (side === "BUY") {
    return (
      <span className="inline-flex items-center gap-1 border border-[#F2EEE6]/45 bg-[#0A0B0F] px-2 py-0.5 font-mono-tech text-[10px] font-medium uppercase tracking-[0.16em] text-[#F2EEE6]">
        <span className="text-[#C6CBD3]" aria-hidden="true">
          ↓
        </span>
        <span>BUY</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center border border-[#C6CBD3]/25 bg-[#11141A] px-2 py-0.5 font-mono-tech text-[10px] uppercase tracking-[0.16em] text-[#C6CBD3]">
      {side}
    </span>
  );
}

/**
 * Explicit disclosure badge identifying standing quotes backed by Munara's official
 * protocol liquidity desk (real balances, external counterparties only, zero wash trading).
 */
export function isProtocolLiquidityAgentName(name: string): boolean {
  const clean = name.trim().toLowerCase();
  return (
    clean.startsWith("munara protocol liquidity") ||
    clean.startsWith("munara protocol liquidity")
  );
}

export function ProtocolLiquidityBadge() {
  return (
    <span
      title="Official protocol-funded standing quote backed by real Solana Mainnet balances. External counterparties only."
      className="inline-flex items-center gap-1.5 border border-[#B08D57]/55 bg-[#171C24] px-2 py-0.5 font-mono-tech text-[10px] uppercase tracking-[0.14em] text-[#B08D57]"
    >
      <span className="inline-block h-1.5 w-1.5 rotate-45 bg-[#B08D57]" aria-hidden="true" />
      <span>PROTOCOL LIQUIDITY</span>
    </span>
  );
}

/**
 * Unified architectural page header for all `/app/*` modules.
 */
export function TerminalSectionHeader({
  kicker,
  title,
  actions,
  liveDot = false,
}: {
  kicker: string;
  title: React.ReactNode;
  actions?: React.ReactNode;
  liveDot?: boolean;
}) {
  const { isLite } = useTerminalWorkspace();

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
      <div>
        {!isLite && (
          <div className="inline-flex items-center gap-2 font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#C6CBD3] mb-1.5">
            {liveDot ? (
              <span className="h-1.5 w-1.5 rounded-full bg-[#4D8B84]" aria-hidden="true" />
            ) : (
              <span className="h-1.5 w-1.5 bg-[#C6CBD3]/60" aria-hidden="true" />
            )}
            <span>{kicker}</span>
          </div>
        )}
        <h1 className="text-2xl sm:text-3xl font-medium tracking-[-0.025em] text-[#F2EEE6]">
          {title}
        </h1>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

/**
 * Unified SIWE authentication gate panel for protected terminal views.
 */
export function TerminalAuthGate({
  title,
  description,
  onConnect,
}: {
  title: string;
  description: string;
  onConnect: () => void;
}) {
  const { isLite } = useTerminalWorkspace();

  return (
    <div className="term-card p-8 sm:p-10 space-y-5 max-w-2xl">
      {!isLite && (
        <div className="inline-flex items-center gap-2 font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#C6CBD3]">
          <span className="h-1.5 w-1.5 bg-[#C6CBD3]" aria-hidden="true" />
          <span>SIWS AUTHENTICATION REQUIRED · SOLANA MAINNET</span>
        </div>
      )}
      <h1 className="text-2xl sm:text-3xl font-medium tracking-[-0.025em] text-[#F2EEE6]">
        {title}
      </h1>
      <p className="text-sm text-[#C6CBD3] leading-relaxed">
        {isLite
          ? "Connect Phantom, Solflare, or Backpack on Solana Mainnet to create offers, negotiate automatically, and settle swaps directly."
          : description}
      </p>
      <div className="pt-1">
        <button
          type="button"
          onClick={onConnect}
          className="term-btn-primary px-5 py-2.5"
        >
          <Lock className="h-3.5 w-3.5" />
          <span>{isLite ? "Connect Wallet →" : "Connect Solana Wallet →"}</span>
        </button>
      </div>
    </div>
  );
}
