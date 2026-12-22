"use client";

import React, { useState } from "react";
import { CheckCircle2, ExternalLink, Lock, RefreshCw, ShieldAlert } from "lucide-react";
import { SOLANA_MAINNET_DEFAULTS } from "@/config/env";
import {
  buildSolanaAtomicOtcTransaction,
  cosignAndBroadcastSolanaTransaction,
  partialSignSolanaTransactionBase64,
} from "@/lib/contracts";
import { formatTokenUnits } from "@/lib/math";
import {
  connectSolanaProvider,
  getPreferredSolanaProvider,
  signSolanaUtf8Message,
} from "@/lib/solana";
import { shortenAddress } from "@/lib/tokens";
import type { AgreementRecord, OrderRecord } from "@/lib/types";
import {
  StatusBadge,
  TerminalAuthGate,
  TerminalSectionHeader,
} from "@/components/terminal/TerminalPrimitives";
import { useTerminalWorkspace } from "@/providers/TerminalProvider";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";

export default function DealsPage() {
  const { authenticated, user, activeProvider, setWalletModalOpen } = useMunaraAuth();
  const { isLite, workspace, refreshWorkspace, pushToast } = useTerminalWorkspace();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [stepProgress, setStepProgress] = useState<string | null>(null);

  if (!authenticated || !user) {
    return (
      <TerminalAuthGate
        title="OTC Deals & On-Chain Settlement"
        description="Sign in via SIWS on Solana Mainnet to review negotiated OTC agreements and authorize non-custodial co-signed Native SOL & SPL swaps directly from your wallet."
        onConnect={() => setWalletModalOpen(true)}
      />
    );
  }

  const agreements = (workspace?.agreements ?? []).filter((a) => a.status !== "Cancelled");
  const orders = (workspace?.orders ?? []).filter((o) => o.status !== "Cancelled");
  const treasuryAddress = SOLANA_MAINNET_DEFAULTS.treasuryAddress;

  const handleApproveAgreement = async (agreement: AgreementRecord) => {
    setBusyKey(`approve:${agreement.id}`);
    try {
      const res = await fetch(`/api/agreements/${agreement.id}/approve`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast("error", data.error || "Authorization failed");
      } else {
        pushToast(
          "success",
          data.order
            ? "Settlement order staged and ready!"
            : "Your approval recorded. Waiting for counterparty."
        );
      }
      await refreshWorkspace();
    } finally {
      setBusyKey(null);
    }
  };

  const handleOrderAction = async (
    order: OrderRecord,
    action: "ESCROW" | "FULFILL" | "CANCEL"
  ) => {
    setBusyKey(`${action}:${order.id}`);
    setStepProgress(null);
    try {
      const provider = activeProvider || getPreferredSolanaProvider();
      if (!provider) {
        pushToast("error", "Solana browser wallet not detected (Phantom, Solflare, or Backpack).");
        return;
      }

      const connectedAddress = await connectSolanaProvider(provider);
      if (connectedAddress.trim() !== user.walletAddress.trim()) {
        pushToast(
          "error",
          `Connected wallet (${shortenAddress(connectedAddress)}) differs from signed-in session (${shortenAddress(user.walletAddress)}). Switch account in your wallet first.`
        );
        return;
      }

      let txHash: string | undefined;

      if (action === "ESCROW") {
        setStepProgress(
          `Building atomic co-signed Solana swap for ${formatTokenUnits(order.baseAmountRaw, order.baseTokenDecimals)} ${order.baseTokenSymbol}…`
        );
        const { tx } = await buildSolanaAtomicOtcTransaction({
          orderId: order.id,
          sellerAddress: order.sellerWallet,
          buyerAddress: order.buyerWallet,
          treasuryAddress,
          baseTokenAddress: order.baseTokenAddress,
          baseTokenDecimals: order.baseTokenDecimals,
          quantityRaw: BigInt(order.baseAmountRaw),
          quoteTokenAddress: order.quoteTokenAddress,
          quoteTokenDecimals: order.quoteTokenDecimals,
          sellerNetRaw: BigInt(order.sellerNetRaw),
          protocolFeeRaw: BigInt(order.protocolFeeRaw),
          minSellerNetRaw: BigInt(order.minSellerNetRaw),
          appliedFeeBps: order.appliedFeeBps,
          feePayerRole: "BUYER",
        });

        setStepProgress("Awaiting Seller partial signature in Solana wallet…");
        const partialBase64 = await partialSignSolanaTransactionBase64(provider, tx);
        txHash = `partial:${partialBase64}`;
      } else if (action === "FULFILL") {
        const partialStored = order.onchainOrderId || order.escrowTxHash || "";
        if (!partialStored.startsWith("partial:")) {
          pushToast(
            "error",
            "Seller must stage their partial signature before Buyer can co-sign and broadcast."
          );
          return;
        }
        const partialTxBase64 = partialStored.slice("partial:".length).trim();

        setStepProgress("Co-signing & broadcasting atomic swap on Solana Mainnet…");
        txHash = await cosignAndBroadcastSolanaTransaction({
          provider,
          partialTxBase64,
        });
      } else {
        setStepProgress("Signing Ed25519 order cancellation in Solana wallet…");
        const cancelSig = await signSolanaUtf8Message(
          provider,
          `munara:cancel:${order.id}`
        );
        txHash = `cancelSig:${cancelSig}`;
      }

      const res = await fetch(`/api/orders/${order.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, txHash }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast("error", data.error || `Settlement ${action} failed`);
      } else {
        pushToast(
          "success",
          action === "FULFILL"
            ? "OTC Trade atomically settled on Solana Mainnet!"
            : action === "ESCROW"
            ? "Seller partial signature staged. Ready for Buyer co-sign & settlement!"
            : "Order cancelled with zero fees."
        );
      }
      await refreshWorkspace();
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Solana wallet action failed");
    } finally {
      setBusyKey(null);
      setStepProgress(null);
    }
  };

  return (
    <div className="space-y-6">
      <TerminalSectionHeader
        kicker="NON-CUSTODIAL CO-SIGNED SETTLEMENT · ZERO TOKEN CUSTODY"
        title={isLite ? "Deals" : "OTC Deals & Settlement"}
        actions={
          <button
            type="button"
            onClick={() => void refreshWorkspace()}
            className="term-btn-secondary px-3.5 py-2"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#C6CBD3]" />
            <span>{isLite ? "Refresh" : "Refresh Deals"}</span>
          </button>
        }
      />

      {stepProgress && (
        <div className="border border-[#B08D57]/60 bg-[#171C24] p-4 font-mono-tech text-xs text-[#F2EEE6] flex items-center gap-3">
          <RefreshCw className="h-4 w-4 text-[#B08D57] animate-spin shrink-0" />
          <span>{stepProgress}</span>
        </div>
      )}

      {agreements.length === 0 ? (
        <div className="term-card p-10 space-y-3">
          <h2 className="text-xl font-medium text-[#F2EEE6]">
            {isLite ? "No active deals yet." : "No OTC agreements reached yet."}
          </h2>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-xl leading-relaxed">
            {isLite
              ? "When your agent agrees on a price with a counterparty, your Solana swap appears here ready to sign."
              : "Once two compatible mandates match and reach agreement, the full fee breakdown and co-signed Solana Mainnet settlement controls appear here automatically."}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {agreements.map((ag) => {
            const ord = orders.find((o) => o.agreementId === ag.id);
            const isSeller = ag.sellerUserId === user.id;
            const isBuyer = ag.buyerUserId === user.id;
            const userNeedsLegacyApprove =
              !ord && ((isSeller && !ag.sellerApprovedAt) || (isBuyer && !ag.buyerApprovedAt));

            const step1Done = true;
            const step2Done = ord?.status === "Escrowed" || ord?.status === "Fulfilled";
            const step3Done = ord?.status === "Fulfilled";

            if (isLite) {
              return (
                <div
                  key={ag.id}
                  className={`term-card p-6 space-y-5 ${
                    step3Done ? "term-card-settled" : "term-card-pending"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1.5">
                        <StatusBadge
                          status={ord ? ord.status : ag.status}
                          label={
                            step3Done
                              ? "Settled"
                              : step2Done
                              ? "Step 2 of 2 · Ready to Co-Sign"
                              : "Step 1 of 2 · Seller Signature"
                          }
                        />
                      </div>
                      <h2 className="text-2xl font-mono-tech font-medium text-[#F2EEE6]">
                        {formatTokenUnits(ag.baseQuantityRaw, ag.baseTokenDecimals)}{" "}
                        {ag.baseTokenSymbol} /{" "}
                        <span className="text-[#C6CBD3]">
                          {formatTokenUnits(
                            isSeller ? ag.sellerNetRaw : ag.quoteGrossRaw,
                            ag.quoteTokenDecimals
                          )}{" "}
                          {ag.quoteTokenSymbol}
                        </span>
                      </h2>
                      <div className="text-xs text-[var(--text-muted)] mt-1">
                        {isSeller
                          ? `You sell ${formatTokenUnits(ag.baseQuantityRaw, ag.baseTokenDecimals)} ${ag.baseTokenSymbol} and receive ${formatTokenUnits(ag.sellerNetRaw, ag.quoteTokenDecimals)} ${ag.quoteTokenSymbol} net (after ${(ag.feeBps / 100).toFixed(2)}% fee)`
                          : `You pay ${formatTokenUnits(ag.quoteGrossRaw, ag.quoteTokenDecimals)} ${ag.quoteTokenSymbol} total and receive ${formatTokenUnits(ag.baseQuantityRaw, ag.baseTokenDecimals)} ${ag.baseTokenSymbol}`}
                      </div>
                    </div>

                    {userNeedsLegacyApprove && (
                      <button
                        type="button"
                        disabled={busyKey === `approve:${ag.id}`}
                        onClick={() => void handleApproveAgreement(ag)}
                        className="term-btn-primary px-5 py-2.5"
                      >
                        <span>{busyKey === `approve:${ag.id}` ? "Preparing…" : "Approve Deal →"}</span>
                      </button>
                    )}
                  </div>

                  {ord && (
                    <div className="border-t border-[var(--border-subtle)] pt-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-[#C6CBD3] flex items-center gap-2">
                        {ord.status === "Fulfilled" ? (
                          <a
                            href={`${SOLANA_MAINNET_DEFAULTS.explorerUrl}/tx/${ord.fulfillTxHash}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 font-mono-tech text-[#F2EEE6] hover:underline"
                          >
                            <CheckCircle2 className="h-4 w-4 text-[#4F8F6B]" />
                            <span>Swap completed · View on Solscan</span>
                            <ExternalLink className="h-3 w-3 text-[#C6CBD3]" />
                          </a>
                        ) : ord.status === "PendingEscrow" ? (
                          <span>
                            {isSeller
                              ? `Sign atomic leg for ${formatTokenUnits(ord.baseAmountRaw, ord.baseTokenDecimals)} ${ord.baseTokenSymbol} to stage swap.`
                              : "Waiting for seller partial signature…"}
                          </span>
                        ) : (
                          <span>
                            {isBuyer
                              ? "Seller signed. Co-sign in wallet to execute atomic swap."
                              : "Signed. Waiting for buyer co-signature…"}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {ord.status === "PendingEscrow" && isSeller && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleOrderAction(ord, "ESCROW")}
                            className="term-btn-primary px-5 py-2.5"
                          >
                            <span>
                              {busyKey === `ESCROW:${ord.id}`
                                ? "Signing…"
                                : `Sign ${formatTokenUnits(ord.baseAmountRaw, ord.baseTokenDecimals)} ${ord.baseTokenSymbol} Leg →`}
                            </span>
                          </button>
                        )}

                        {ord.status === "Escrowed" && isBuyer && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleOrderAction(ord, "FULFILL")}
                            className="term-btn-primary px-5 py-2.5"
                          >
                            <span>
                              {busyKey === `FULFILL:${ord.id}` ? "Settling…" : "Co-Sign & Settle →"}
                            </span>
                          </button>
                        )}

                        {ord.status === "Escrowed" && isSeller && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleOrderAction(ord, "CANCEL")}
                            className="term-btn-secondary px-3.5 py-2 text-xs"
                          >
                            Cancel Order
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            }

            return (
              <div
                key={ag.id}
                className={`term-card p-6 space-y-5 ${
                  step3Done ? "term-card-settled" : "term-card-pending"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-mono-tech text-xs">
                      <span className="text-[#C6CBD3]">DEAL {ag.id.slice(0, 8)}</span>
                      <StatusBadge status={ord ? ord.status : ag.status} />
                      <span className="border border-[var(--border)] bg-[#171C24] px-2.5 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[#F2EEE6]">
                        ROLE: {isSeller ? "SELLER" : "BUYER"}
                      </span>
                    </div>
                    <h2 className="mt-2 text-xl font-medium text-[#F2EEE6]">
                      {formatTokenUnits(ag.baseQuantityRaw, ag.baseTokenDecimals)}{" "}
                      {ag.baseTokenSymbol} /{" "}
                      <span className="text-[#C6CBD3]">
                        {formatTokenUnits(ag.quoteGrossRaw, ag.quoteTokenDecimals)}{" "}
                        {ag.quoteTokenSymbol}
                      </span>
                    </h2>
                  </div>

                  <div className="font-mono-tech text-xs text-[var(--text-muted)] text-right">
                    <div>Seller: {shortenAddress(ag.sellerWallet, 4)}</div>
                    <div>Buyer: {shortenAddress(ag.buyerWallet, 4)}</div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 font-mono-tech text-[11px]">
                  {[
                    {
                      num: "01",
                      title: "TERMS AGREED",
                      done: step1Done,
                      current: false,
                      sub: "Negotiation Converged ✓",
                    },
                    {
                      num: "02",
                      title: "SELLER PARTIAL SIGN",
                      done: step2Done,
                      current: !step2Done,
                      sub: step2Done
                        ? `${ag.baseTokenSymbol} Leg Signed ✓`
                        : `Awaiting Seller (${shortenAddress(ag.sellerWallet, 4)})`,
                    },
                    {
                      num: "03",
                      title: "BUYER ATOMIC SWAP",
                      done: step3Done,
                      current: step2Done && !step3Done,
                      sub: step3Done
                        ? "Settled Atomically ✓"
                        : `Awaiting Buyer (${shortenAddress(ag.buyerWallet, 4)})`,
                    },
                  ].map((st) => (
                    <div
                      key={st.num}
                      className={`border p-3.5 ${
                        st.done
                          ? "border-[#4F8F6B]/45 bg-[#171C24] text-[#F2EEE6]"
                          : st.current
                          ? "border-[#B08D57]/55 bg-[#171C24] text-[#F2EEE6]"
                          : "border-[var(--border-subtle)] bg-[#0A0B0F] text-[var(--text-muted)]"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px]">
                        <span>STEP {st.num}</span>
                        {st.done ? (
                          <span className="text-[#4F8F6B]" aria-hidden="true">
                            ✓
                          </span>
                        ) : st.current ? (
                          <span
                            className="inline-block h-1.5 w-1.5 rotate-45 bg-[#B08D57]"
                            aria-hidden="true"
                          />
                        ) : (
                          <span className="text-[var(--text-muted)]" aria-hidden="true">
                            ·
                          </span>
                        )}
                      </div>
                      <div className="mt-1 font-medium text-[#F2EEE6]">{st.title}</div>
                      <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{st.sub}</div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border border-[var(--border)] bg-[#0A0B0F] p-4 font-mono-tech text-xs">
                  <div>
                    <div className="text-[var(--text-muted)] text-[10px]">BUYER PAYS (GROSS)</div>
                    <div className="text-sm text-[#F2EEE6] mt-1">
                      {formatTokenUnits(ag.quoteGrossRaw, ag.quoteTokenDecimals)}{" "}
                      {ag.quoteTokenSymbol}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)] text-[10px]">
                      PROTOCOL FEE ({ag.feeBps} BPS · ON FILL ONLY)
                    </div>
                    <div className="text-sm text-[#C6CBD3] mt-1">
                      {formatTokenUnits(ag.protocolFeeRaw, ag.quoteTokenDecimals)}{" "}
                      {ag.quoteTokenSymbol}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)] text-[10px]">
                      SELLER RECEIVES (NET)
                    </div>
                    <div className="text-sm text-[#F2EEE6] mt-1">
                      {formatTokenUnits(ag.sellerNetRaw, ag.quoteTokenDecimals)}{" "}
                      {ag.quoteTokenSymbol}
                    </div>
                  </div>
                </div>

                {userNeedsLegacyApprove && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busyKey === `approve:${ag.id}`}
                      onClick={() => void handleApproveAgreement(ag)}
                      className="term-btn-primary px-5 py-2.5"
                    >
                      <span>
                        {busyKey === `approve:${ag.id}`
                          ? "STAGING…"
                          : `Authorize as ${isSeller ? "Seller" : "Buyer"} →`}
                      </span>
                    </button>
                  </div>
                )}

                {ord && (
                  <div className="border-t border-[var(--border-subtle)] pt-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[#C6CBD3] flex items-center gap-2">
                      {ord.status === "Fulfilled" ? (
                        <a
                          href={`${SOLANA_MAINNET_DEFAULTS.explorerUrl}/tx/${ord.fulfillTxHash}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-mono-tech text-[#F2EEE6] hover:underline"
                        >
                          <CheckCircle2 className="h-4 w-4 text-[#4F8F6B]" />
                          <span>
                            ATOMIC SWAP COMPLETED · SOLSCAN TX {ord.fulfillTxHash?.slice(0, 14)}…
                          </span>
                          <ExternalLink className="h-3 w-3 text-[#C6CBD3]" />
                        </a>
                      ) : ord.status === "Cancelled" ? (
                        <span className="inline-flex items-center gap-1.5 font-mono-tech text-[var(--text-muted)]">
                          <ShieldAlert className="h-4 w-4" />
                          <span>ORDER CANCELLED · 0 FEE CHARGED</span>
                        </span>
                      ) : ord.status === "PendingEscrow" ? (
                        <span className="inline-flex items-center gap-1.5 font-mono-tech">
                          <Lock className="h-3.5 w-3.5 text-[#B08D57]" />
                          <span>
                            {isSeller
                              ? `Your turn (Seller): Sign atomic transfer of ${formatTokenUnits(ord.baseAmountRaw, ord.baseTokenDecimals)} ${ord.baseTokenSymbol} (non-custodial)`
                              : `Waiting for Seller (${shortenAddress(ord.sellerWallet, 4)}) to sign ${formatTokenUnits(ord.baseAmountRaw, ord.baseTokenDecimals)} ${ord.baseTokenSymbol} leg…`}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-mono-tech">
                          <Lock className="h-3.5 w-3.5 text-[#B08D57]" />
                          <span>
                            {isBuyer
                              ? `Your turn (Buyer): Co-sign ${formatTokenUnits(ord.quoteGrossRaw, ord.quoteTokenDecimals)} ${ord.quoteTokenSymbol} & settle ${formatTokenUnits(ord.baseAmountRaw, ord.baseTokenDecimals)} ${ord.baseTokenSymbol} atomically`
                              : `Signed ✓ Waiting for Buyer (${shortenAddress(ord.buyerWallet, 4)}) to co-sign & broadcast…`}
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {ord.status === "PendingEscrow" && isSeller && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleOrderAction(ord, "ESCROW")}
                          className="term-btn-primary px-5 py-2.5"
                        >
                          <span>
                            {busyKey === `ESCROW:${ord.id}`
                              ? "SIGNING IN WALLET…"
                              : `1. Sign ${formatTokenUnits(ord.baseAmountRaw, ord.baseTokenDecimals)} ${ord.baseTokenSymbol} Leg →`}
                          </span>
                        </button>
                      )}

                      {ord.status === "Escrowed" && isBuyer && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleOrderAction(ord, "FULFILL")}
                          className="term-btn-primary px-5 py-2.5"
                        >
                          <span>
                            {busyKey === `FULFILL:${ord.id}`
                              ? "SETTLING SWAP…"
                              : `2. Co-Sign ${formatTokenUnits(ord.quoteGrossRaw, ord.quoteTokenDecimals)} ${ord.quoteTokenSymbol} → Receive ${formatTokenUnits(ord.baseAmountRaw, ord.baseTokenDecimals)} ${ord.baseTokenSymbol}`}
                          </span>
                        </button>
                      )}

                      {ord.status === "Escrowed" && isSeller && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleOrderAction(ord, "CANCEL")}
                          className="border border-[var(--border)] bg-[#0A0B0F] px-3.5 py-2 font-mono-tech text-xs uppercase tracking-wider text-[var(--text-muted)] hover:border-[var(--error)] hover:text-[#E6C5C5] transition-colors"
                        >
                          Cancel Order
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
