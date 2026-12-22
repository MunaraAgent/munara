"use client";

import React, { useState } from "react";
import { CreditCard, ExternalLink, ShieldCheck } from "lucide-react";
import { SOLANA_MAINNET_DEFAULTS } from "@/config/env";
import { executeSolanaSlotPayment } from "@/lib/contracts";
import { formatTokenUnits } from "@/lib/math";
import { getPreferredSolanaProvider } from "@/lib/solana";
import type { PaymentIntentRecord } from "@/lib/types";
import {
  StatusBadge,
  TerminalAuthGate,
  TerminalSectionHeader,
} from "@/components/terminal/TerminalPrimitives";
import { useTerminalWorkspace } from "@/providers/TerminalProvider";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";

export default function BillingAndUsagePage() {
  const { authenticated, user, activeProvider, setWalletModalOpen } = useMunaraAuth();
  const { workspace, refreshWorkspace, pushToast } = useTerminalWorkspace();
  const [activeIntent, setActiveIntent] = useState<PaymentIntentRecord | null>(null);
  const [busy, setBusy] = useState(false);

  if (!authenticated || !user) {
    return (
      <TerminalAuthGate
        title="Billing & Usage"
        description="Sign in via SIWS on Solana Mainnet to manage concurrent agent slots, verified on-chain USDC payments, and AI usage quotas."
        onConnect={() => setWalletModalOpen(true)}
      />
    );
  }

  const quota = workspace?.quota;
  const cfg = workspace?.protocolConfig;
  const entitlements = workspace?.entitlements ?? [];
  const fees = workspace?.protocolFees ?? [];
  const aiUsage = workspace?.aiUsage ?? [];
  const liveSlotPaymentReady = Boolean(workspace?.diagnostics.slotPaymentContractConfigured);

  const dailyAiSpent = aiUsage.reduce((acc, u) => acc + u.estimatedCostUsd, 0);
  const aiPct = Math.min(
    100,
    Math.round((dailyAiSpent / Math.max(0.01, cfg?.dailyAiBudgetUsd ?? 3)) * 100)
  );

  const handleCreateIntent = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/billing/slot-intent", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        pushToast("error", data.error || "Could not create payment intent");
      } else {
        setActiveIntent(data.intent);
      }
      await refreshWorkspace();
    } finally {
      setBusy(false);
    }
  };

  const handlePayIntent = async (intent: PaymentIntentRecord, simulate: boolean) => {
    setBusy(true);
    try {
      let txHash: string | undefined;

      if (!simulate) {
        const provider = activeProvider || getPreferredSolanaProvider();
        if (!provider) {
          pushToast("error", "Connect Phantom, Solflare, or Backpack to sign on Solana Mainnet.");
          return;
        }

        txHash = await executeSolanaSlotPayment({
          provider,
          payerAddress: user.walletAddress,
          treasuryAddress: intent.recipientTreasury,
          paymentMintAddress: intent.paymentTokenAddress,
          amountRaw: BigInt(intent.amountRaw),
          decimals: intent.paymentTokenDecimals,
          paymentIntentId: intent.id,
        });
      }

      const res = await fetch("/api/billing/slot-intent", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentIntentId: intent.id,
          txHash,
          simulate,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast("error", data.error || "Payment verification failed");
      } else {
        pushToast("success", "+1 Active Agent Slot unlocked for 30 days");
        setActiveIntent(null);
      }
      await refreshWorkspace();
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Transaction cancelled");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <TerminalSectionHeader
        kicker="TRANSPARENT MONETIZATION · NON-RECURRING ENTITLEMENTS"
        title="Billing & Usage"
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 term-stagger-1">
        <div className="term-card p-5 space-y-2">
          <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            CONCURRENT AGENT SLOTS
          </div>
          <div className="font-mono-tech text-2xl text-[#F2EEE6]">
            {quota ? `${quota.usedSlots} / ${quota.totalSlots}` : "0 / 3"}
          </div>
          <div className="flex gap-1">
            {Array.from({ length: Math.min(8, quota?.totalSlots ?? 3) }).map((_, i) => (
              <div
                key={i}
                className={`h-1 flex-1 ${
                  i < (quota?.usedSlots ?? 0) ? "bg-[#4D8B84]" : "bg-[#0A0B0F]"
                }`}
              />
            ))}
          </div>
          <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
            {quota?.includedSlots ?? 3} included ({quota?.tier ?? "BASE"}) +{" "}
            {quota?.paidActiveSlots ?? 0} paid
          </div>
        </div>

        <div className="term-card p-5 space-y-2">
          <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            EXTRA SLOT RATE (NON-RECURRING)
          </div>
          <div className="font-mono-tech text-2xl text-[#F2EEE6]">
            {cfg?.slotPriceUsdc ?? "0.20"} USDC
          </div>
          <div className="h-1 w-full bg-[#0A0B0F]">
            <div className="h-full w-1/3 bg-[#C6CBD3]" />
          </div>
          <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
            Valid for {cfg?.slotDurationDays ?? 30} days · Zero auto-renewal
          </div>
        </div>

        <div className="term-card p-5 space-y-2">
          <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            AI PROPOSAL BUDGET (24H)
          </div>
          <div className="font-mono-tech text-2xl text-[#F2EEE6]">
            ${dailyAiSpent.toFixed(4)} / ${(cfg?.dailyAiBudgetUsd ?? 3).toFixed(2)}
          </div>
          <div className="h-1 w-full bg-[#0A0B0F] overflow-hidden">
            <div
              className="h-full bg-[#C6CBD3]"
              style={{ width: `${Math.max(4, aiPct)}%` }}
            />
          </div>
          <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
            Mode: {workspace?.diagnostics.aiProvider.toUpperCase() ?? "DETERMINISTIC"}
          </div>
        </div>
      </div>

      <section className="term-card p-6 space-y-5 term-stagger-2">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-medium text-[#F2EEE6] flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-[#C6CBD3]" />
              <span>Purchase Additional 30-Day Active Agent Slot</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] max-w-2xl leading-relaxed">
              Adds +1 concurrent active slot for {cfg?.slotDurationDays ?? 30} days at{" "}
              {cfg?.slotPriceUsdc ?? "0.20"} USDC on Solana Mainnet. One-time explicit SPL transfer
              verified on-chain against your unique anti-replay paymentIntentId.
            </p>
          </div>

          {!activeIntent && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateIntent()}
              className="term-btn-primary px-5 py-2.5"
            >
              <span>
                {busy
                  ? "PREPARING INTENT…"
                  : `Create ${cfg?.slotPriceUsdc ?? "0.20"} USDC Payment Intent →`}
              </span>
            </button>
          )}
        </div>

        {activeIntent && (
          <div className="border border-[#B08D57]/55 bg-[#171C24] p-5 space-y-4 font-mono-tech text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusBadge status="PENDING" label="PAYMENT INTENT ISSUED" />
              <span className="text-[var(--text-muted)]">
                EXPIRES: {new Date(activeIntent.expiresAt).toLocaleTimeString()}
              </span>
            </div>
            <div className="break-all text-[11px] text-[#C6CBD3]">
              Intent ID: {activeIntent.intentHash} · Treasury:{" "}
              <a
                href={`${SOLANA_MAINNET_DEFAULTS.explorerUrl}/account/${activeIntent.recipientTreasury}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#F2EEE6] hover:underline"
              >
                {activeIntent.recipientTreasury}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border-subtle)]">
              <span className="text-[#F2EEE6]">
                Exact Amount:{" "}
                {formatTokenUnits(activeIntent.amountRaw, activeIntent.paymentTokenDecimals)}{" "}
                {activeIntent.paymentTokenSymbol}
              </span>

              {liveSlotPaymentReady ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePayIntent(activeIntent, false)}
                  className="term-btn-primary px-4 py-2"
                >
                  <span>
                    {busy
                      ? "CONFIRMING ON SOLANA…"
                      : `Sign & Pay ${cfg?.slotPriceUsdc ?? "0.20"} USDC On-Chain →`}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePayIntent(activeIntent, true)}
                  className="term-btn-secondary px-4 py-2"
                >
                  <span>
                    {busy ? "SIMULATING RECEIPT…" : "Confirm 0.20 USDC Payment (SANDBOX) →"}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] pt-1">
          <ShieldCheck className="h-4 w-4 text-[#C6CBD3] shrink-0" />
          <span>No charges are ever collected for drafts, matching, or failed negotiations.</span>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3]">
          Slot Entitlements ({entitlements.length})
        </h2>
        {entitlements.length === 0 ? (
          <div className="term-card p-6 text-xs text-[var(--text-muted)]">
            Using base free concurrent allowance ({quota?.includedSlots ?? 3} slots).
          </div>
        ) : (
          <div className="space-y-2">
            {entitlements.map((e) => (
              <div
                key={e.id}
                className="term-card p-4 flex flex-wrap items-center justify-between gap-2 font-mono-tech text-xs"
              >
                <span className="text-[#F2EEE6]">
                  +{e.slotsGranted} Active Agent Slot · Status: {e.status}
                </span>
                <span className="text-[var(--text-muted)]">
                  Expires {new Date(e.expiresAt).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3]">
          Settled Protocol Fees ({fees.length})
        </h2>
        {fees.length === 0 ? (
          <div className="term-card p-6 text-xs text-[var(--text-muted)]">
            0 settlement fees charged. Protocol fees accrue strictly when an OTC order settles.
          </div>
        ) : (
          <div className="space-y-2">
            {fees.map((f) => (
              <div
                key={f.id}
                className="term-card p-4 flex flex-wrap items-center justify-between gap-2 font-mono-tech text-xs"
              >
                <div className="text-[#C6CBD3]">
                  Gross: {formatTokenUnits(f.grossAmountRaw, f.tokenDecimals)} {f.tokenSymbol} ·
                  Fee ({f.feeBps} bps):{" "}
                  <strong className="text-[#F2EEE6] font-medium">
                    {formatTokenUnits(f.feeAmountRaw, f.tokenDecimals)} {f.tokenSymbol}
                  </strong>{" "}
                  · Seller Net: {formatTokenUnits(f.sellerNetRaw, f.tokenDecimals)}{" "}
                  {f.tokenSymbol}
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {f.isSimulation ? "SANDBOX" : `SLOT #${f.blockNumber}`}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
