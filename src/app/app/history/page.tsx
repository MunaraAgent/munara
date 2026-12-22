"use client";

import React from "react";
import { ExternalLink } from "lucide-react";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";
import { useTerminalWorkspace } from "@/providers/TerminalProvider";
import { formatTokenUnits } from "@/lib/math";
import {
  StatusBadge,
  TerminalAuthGate,
  TerminalSectionHeader,
} from "@/components/terminal/TerminalPrimitives";

export default function TransactionHistoryPage() {
  const { authenticated, setWalletModalOpen } = useMunaraAuth();
  const { isLite, workspace } = useTerminalWorkspace();

  if (!authenticated) {
    return (
      <TerminalAuthGate
        title="Transaction History"
        description="Sign in via SIWS on Solana Mainnet to inspect verified on-chain OTC trade receipts."
        onConnect={() => setWalletModalOpen(true)}
      />
    );
  }

  const trades = workspace?.trades ?? [];
  const payments = workspace?.payments ?? [];
  const explorerUrl = workspace?.diagnostics.explorerUrl;

  return (
    <div className="space-y-8">
      <TerminalSectionHeader
        kicker="CONFIRMED SETTLEMENT LEDGER · ZERO ESTIMATED ENTRIES"
        title={isLite ? "History" : "Transaction History"}
      />

      <section className="space-y-3 term-stagger-1">
        {!isLite && (
          <h2 className="font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3]">
            Confirmed OTC Settlements ({trades.length})
          </h2>
        )}

        {trades.length === 0 ? (
          <div className="term-card p-8 text-xs text-[var(--text-muted)]">
            {isLite
              ? "No completed swaps yet."
              : "No completed OTC settlements recorded for this principal yet."}
          </div>
        ) : (
          <div className="space-y-3">
            {trades.map((tr) => (
              <div
                key={tr.id}
                className="term-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-mono-tech text-xs"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-[#F2EEE6]">
                      {formatTokenUnits(tr.baseAmountRaw, tr.baseDecimals)} {tr.baseTokenSymbol} →{" "}
                      <strong className="text-[#F2EEE6] font-medium">
                        {formatTokenUnits(tr.quoteGrossRaw, tr.quoteDecimals)}{" "}
                        {tr.quoteTokenSymbol}
                      </strong>
                    </span>
                    {tr.isSimulation ? (
                      <StatusBadge status="PENDING" label="SANDBOX" />
                    ) : (
                      <StatusBadge
                        status="CONFIRMED"
                        label={isLite ? "Settled" : `SLOT #${tr.blockNumber}`}
                      />
                    )}
                  </div>
                  {!isLite && (
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Fee ({tr.appliedFeeBps} bps):{" "}
                      {formatTokenUnits(tr.protocolFeeRaw, tr.quoteDecimals)} {tr.quoteTokenSymbol} ·
                      Seller Net:{" "}
                      {formatTokenUnits(tr.sellerNetRaw, tr.quoteDecimals)} {tr.quoteTokenSymbol}
                    </div>
                  )}
                </div>

                <div className="sm:text-right text-[11px] text-[var(--text-muted)]">
                  {explorerUrl && !tr.isSimulation ? (
                    <a
                      href={`${explorerUrl.replace(/\/$/, "")}/tx/${tr.txHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#F2EEE6] hover:underline"
                    >
                      <span>{tr.txHash.slice(0, 14)}…</span>
                      <ExternalLink className="h-3 w-3 text-[#C6CBD3]" />
                    </a>
                  ) : (
                    <span>{tr.txHash.slice(0, 18)}…</span>
                  )}
                  <div className="mt-0.5">{new Date(tr.confirmedAt).toLocaleString()}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {payments.length > 0 && (
        <section className="space-y-3 term-stagger-2">
          <h2 className="font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3]">
            Protocol Receipts ({payments.length})
          </h2>
          <div className="space-y-2.5">
            {payments.map((p) => (
              <div
                key={p.id}
                className="term-card p-4 flex flex-wrap items-center justify-between gap-2 font-mono-tech text-xs"
              >
                <div>
                  <span className="text-[#F2EEE6]">
                    {formatTokenUnits(p.amountRaw, p.tokenDecimals)} {p.tokenSymbol}
                  </span>
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {p.txHash.slice(0, 16)}… · {new Date(p.confirmedAt).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
