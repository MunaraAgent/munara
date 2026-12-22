"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Lock, Play, Shield } from "lucide-react";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";
import { useTerminalWorkspace } from "@/providers/TerminalProvider";
import { formatTokenUnits } from "@/lib/math";
import {
  MandateSideBadge,
  StatusBadge,
  TerminalSectionHeader,
} from "@/components/terminal/TerminalPrimitives";

interface PublicTurn {
  id: string;
  roundNumber: number;
  actorSide: string;
  eventCode: string;
  proposedQuoteGrossRaw: string | null;
  protocolFeeRaw: string | null;
  sellerNetRaw: string | null;
  rationalePublic: string;
  aiMode: string;
}

interface PublicNeg {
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
  turns: PublicTurn[];
}

export default function NegotiationsPage() {
  const { authenticated, user, setWalletModalOpen } = useMunaraAuth();
  const { isLite, workspace, triggerOrchestration, orchestrating, refreshWorkspace, pushToast } =
    useTerminalWorkspace();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [publicNegs, setPublicNegs] = useState<PublicNeg[]>([]);

  useEffect(() => {
    fetch("/api/network", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setPublicNegs(d.recentNegotiations ?? []))
      .catch(() => {});
  }, []);

  const negotiations = workspace?.negotiations ?? [];
  const activeNeg =
    negotiations.find((n) => n.id === selectedId) ?? negotiations[0] ?? null;

  const negMessages = useMemo(() => {
    if (!activeNeg || !workspace) return [];
    return workspace.messages.filter((m) => m.negotiationId === activeNeg.id);
  }, [activeNeg, workspace]);

  const linkedAgreement = useMemo(() => {
    if (!activeNeg || !workspace) return null;
    return workspace.agreements.find((a) => a.negotiationId === activeNeg.id) ?? null;
  }, [activeNeg, workspace]);

  const ownAgent = useMemo(() => {
    if (!activeNeg || !workspace || !user) return null;
    return (
      workspace.agents.find(
        (a) => a.id === activeNeg.sellerAgentId || a.id === activeNeg.buyerAgentId
      ) ?? null
    );
  }, [activeNeg, workspace, user]);

  if (!authenticated || negotiations.length === 0) {
    const pubActive =
      publicNegs.find((n) => n.id === selectedId) ?? publicNegs[0] ?? null;
    return (
      <div className="space-y-6">
        <TerminalSectionHeader
          kicker="SOLANA MAINNET · LIVE NEGOTIATION INSPECTOR"
          title="Negotiations"
          liveDot
          actions={
            !authenticated ? (
              <button
                type="button"
                onClick={() => setWalletModalOpen(true)}
                className="term-btn-primary px-4 py-2"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Connect Wallet to Negotiate →</span>
              </button>
            ) : (
              <Link href="/app/create" className="term-btn-primary px-4 py-2">
                <span>Deploy Your Mandate →</span>
              </Link>
            )
          }
        />

        {pubActive ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 space-y-2.5">
              {publicNegs.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setSelectedId(n.id)}
                  className={`term-card w-full p-4 text-left ${
                    pubActive.id === n.id ? "border-[#F2EEE6]! bg-[#171C24]!" : ""
                  }`}
                >
                  <div className="flex items-center justify-between font-mono-tech text-xs">
                    <span className="text-[#F2EEE6] font-medium">{n.pair}</span>
                    <StatusBadge status={n.status} />
                  </div>
                  <div className="mt-1.5 font-mono-tech text-[11px] text-[var(--text-muted)]">
                    Size: {formatTokenUnits(n.quantityRaw, n.baseTokenDecimals)}{" "}
                    {n.baseTokenSymbol} · Round {n.currentRound}/{n.maxRounds}
                  </div>
                </button>
              ))}
            </div>

            <div className="lg:col-span-8 space-y-4">
              <div className="term-card p-6 space-y-2">
                <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                  PUBLIC NETWORK SESSION {pubActive.id.slice(0, 8)} · PRIVATE RESERVATION FLOORS REDACTED
                </span>
                <h2 className="text-xl font-medium text-[#F2EEE6]">
                  {formatTokenUnits(pubActive.quantityRaw, pubActive.baseTokenDecimals)}{" "}
                  {pubActive.baseTokenSymbol} ↔ {pubActive.quoteTokenSymbol}
                </h2>
              </div>

              <div className="term-card divide-y divide-[var(--border-subtle)]">
                {pubActive.turns.map((m) => (
                  <div key={m.id} className="p-4 sm:p-5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[11px]">
                      <div className="inline-flex items-center gap-2">
                        <MandateSideBadge side={m.actorSide} />
                        <span className="text-[#F2EEE6]">{m.eventCode}</span>
                      </div>
                      <span className="text-[var(--text-muted)]">
                        ROUND {m.roundNumber} · {m.aiMode.toUpperCase()}
                      </span>
                    </div>
                    <p className="text-xs text-[#C6CBD3] leading-relaxed">{m.rationalePublic}</p>
                    {m.proposedQuoteGrossRaw && (
                      <div className="font-mono-tech text-[11px] text-[var(--text-muted)] pt-1 flex flex-wrap gap-x-4 gap-y-1">
                        <span>
                          Gross:{" "}
                          <strong className="text-[#F2EEE6] font-medium">
                            {formatTokenUnits(
                              m.proposedQuoteGrossRaw,
                              pubActive.quoteTokenDecimals
                            )}{" "}
                            {pubActive.quoteTokenSymbol}
                          </strong>
                        </span>
                        <span>
                          Fee ({pubActive.feeBps} bps):{" "}
                          <strong className="text-[#C6CBD3] font-medium">
                            {formatTokenUnits(
                              m.protocolFeeRaw || "0",
                              pubActive.quoteTokenDecimals
                            )}
                          </strong>
                        </span>
                        <span>
                          Seller Net:{" "}
                          <strong className="text-[#F2EEE6] font-medium">
                            {formatTokenUnits(
                              m.sellerNetRaw || "0",
                              pubActive.quoteTokenDecimals
                            )}{" "}
                            {pubActive.quoteTokenSymbol}
                          </strong>
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="term-card p-10 space-y-4">
            <h2 className="text-xl font-medium text-[#F2EEE6]">
              Awaiting complementary OTC counterparties.
            </h2>
            <p className="text-xs text-[var(--text-muted)] max-w-xl">
              Deploy a BUY or SELL mandate on Solana Mainnet to initiate bounded
              multi-round negotiation.
            </p>
          </div>
        )}
      </div>
    );
  }

  const quotePoints = negMessages
    .filter((m) => m.proposedQuoteGrossRaw !== null)
    .map((m, idx) => ({
      idx,
      round: m.roundNumber,
      side: m.actorSide,
      gross: Number(m.proposedQuoteGrossRaw) / 10 ** (activeNeg?.quoteTokenDecimals ?? 6),
    }));

  const handleApprove = async (agreementId: string) => {
    setApproving(true);
    try {
      const res = await fetch(`/api/agreements/${agreementId}/approve`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast("error", data.error || "Failed to approve agreement");
      } else {
        pushToast("success", "Agreement approved by principal");
      }
      await refreshWorkspace();
    } finally {
      setApproving(false);
    }
  };

  return (
    <div className="space-y-6">
      <TerminalSectionHeader
        kicker="STRUCTURED COUNTEROFFER ENGINE · SOLANA MAINNET"
        title="Negotiations"
        liveDot
        actions={
          <button
            type="button"
            disabled={orchestrating}
            onClick={() => void triggerOrchestration()}
            className="term-btn-secondary px-4 py-2"
          >
            <Play className="h-3.5 w-3.5 text-[#C6CBD3]" />
            <span>{orchestrating ? "Stepping Rounds…" : "Run Matching & Rounds"}</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-2.5">
          {negotiations.map((n) => {
            const selected = activeNeg?.id === n.id;
            const pctRound = Math.min(
              100,
              Math.round((n.currentRound / Math.max(1, n.maxRounds)) * 100)
            );
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => setSelectedId(n.id)}
                className={`term-card w-full p-4 text-left ${
                  selected ? "border-[#F2EEE6]! bg-[#171C24]!" : ""
                }`}
              >
                <div className="flex items-center justify-between font-mono-tech text-xs">
                  <span className="text-[#F2EEE6] font-medium">
                    {n.baseTokenSymbol} / {n.quoteTokenSymbol}
                  </span>
                  <StatusBadge status={n.status === "Active" ? "Negotiating" : n.status} label={n.status} />
                </div>
                <div className="mt-1.5 font-mono-tech text-[11px] text-[var(--text-muted)]">
                  Size: {formatTokenUnits(n.quantityRaw, n.baseTokenDecimals)}{" "}
                  {n.baseTokenSymbol} · Round {n.currentRound}/{n.maxRounds}
                </div>
                <div className="mt-2.5 h-1 w-full bg-[#0A0B0F] overflow-hidden">
                  <div
                    className="h-full transition-all duration-300"
                    style={{
                      width: `${pctRound}%`,
                      backgroundColor:
                        n.status === "Active" || n.status === "Agreed"
                          ? "#B08D57"
                          : "#C6CBD3",
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        {activeNeg && (
          <div className="lg:col-span-8 space-y-5">
            <div className="term-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                <div>
                  <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                    SESSION {activeNeg.id.slice(0, 8)} · FEE SNAPSHOT: {activeNeg.feeBps} BPS
                  </span>
                  <h2 className="text-xl font-medium text-[#F2EEE6] mt-0.5">
                    {formatTokenUnits(activeNeg.quantityRaw, activeNeg.baseTokenDecimals)}{" "}
                    {activeNeg.baseTokenSymbol} ↔ {activeNeg.quoteTokenSymbol}
                  </h2>
                </div>

                {activeNeg.status === "Active" && (
                  <button
                    type="button"
                    disabled={orchestrating}
                    onClick={() => void triggerOrchestration(activeNeg.id)}
                    className="term-btn-primary px-4 py-2"
                  >
                    <span>{orchestrating ? "Advancing…" : "Step Next Turn →"}</span>
                  </button>
                )}
              </div>

              {ownAgent && (
                <div className="border border-[var(--border)] bg-[#171C24] p-3.5 flex flex-wrap items-center justify-between gap-2 font-mono-tech text-xs">
                  <span className="inline-flex items-center gap-2 text-[#C6CBD3]">
                    <Shield className="h-3.5 w-3.5 text-[#C6CBD3]" />
                    <span>
                      PRIVATE MANDATE ({ownAgent.side} · {ownAgent.strategy.toUpperCase()}):
                    </span>
                  </span>
                  <span className="text-[#C6CBD3]">
                    {ownAgent.side === "SELL" ? "Min Net Floor:" : "Max Gross Cap:"}{" "}
                    <strong className="text-[#F2EEE6] font-medium">
                      {formatTokenUnits(ownAgent.limitQuoteRaw, ownAgent.quoteTokenDecimals)}{" "}
                      {ownAgent.quoteTokenSymbol}
                    </strong>
                  </span>
                </div>
              )}

              {quotePoints.length > 0 && (
                <div className="border border-[var(--border)] bg-[#0A0B0F] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[10px] uppercase tracking-[0.18em] text-[var(--text-muted)] mb-2">
                    <span>QUOTE CONVERGENCE TRAJECTORY ({activeNeg.quoteTokenSymbol} GROSS)</span>
                    <span className="text-[#C6CBD3]">
                      <span>□ SELL ASK</span> · <span>● BUY BID</span>
                    </span>
                  </div>
                  <svg viewBox="0 0 540 130" className="w-full h-28 overflow-visible">
                    {(() => {
                      const vals = quotePoints.map((p) => p.gross);
                      const minV = Math.min(...vals) * 0.996;
                      const maxV = Math.max(...vals) * 1.004 || 1;
                      const span = Math.max(1e-6, maxV - minV);
                      const coords = quotePoints.map((p, i) => ({
                        x:
                          quotePoints.length === 1
                            ? 270
                            : 36 + (i / (quotePoints.length - 1)) * 468,
                        y: 102 - ((p.gross - minV) / span) * 74,
                        p,
                      }));
                      const pathD = coords
                        .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.y}`)
                        .join(" ");
                      return (
                        <>
                          {[28, 65, 102].map((gy) => (
                            <line
                              key={gy}
                              x1="28"
                              y1={gy}
                              x2="512"
                              y2={gy}
                              stroke="rgba(198,203,211,0.08)"
                              strokeWidth="1"
                            />
                          ))}
                          {coords.length > 1 && (
                            <path d={pathD} fill="none" stroke="#C6CBD3" strokeWidth="1.6" />
                          )}
                          {coords.map((c) =>
                            c.p.side === "SELL" ? (
                              <rect
                                key={c.p.idx}
                                x={c.x - 4}
                                y={c.y - 4}
                                width="8"
                                height="8"
                                fill="#0A0B0F"
                                stroke="#F2EEE6"
                                strokeWidth="1.6"
                              />
                            ) : (
                              <circle
                                key={c.p.idx}
                                cx={c.x}
                                cy={c.y}
                                r="4"
                                fill="#F2EEE6"
                                stroke="#0A0B0F"
                                strokeWidth="1.2"
                              />
                            )
                          )}
                        </>
                      );
                    })()}
                  </svg>
                </div>
              )}
            </div>

            {linkedAgreement && (
              <div className="term-card term-card-pending p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2.5">
                    <StatusBadge status={linkedAgreement.status} label={`AGREEMENT · ${linkedAgreement.status}`} />
                  </div>
                  <Link
                    href="/app/deals"
                    className="term-btn-primary px-4 py-1.5 text-xs"
                  >
                    <span>Open Settlement →</span>
                  </Link>
                </div>

                {user &&
                  ((linkedAgreement.sellerUserId === user.id &&
                    !linkedAgreement.sellerApprovedAt) ||
                    (linkedAgreement.buyerUserId === user.id &&
                      !linkedAgreement.buyerApprovedAt)) && (
                    <button
                      type="button"
                      disabled={approving}
                      onClick={() => void handleApprove(linkedAgreement.id)}
                      className="term-btn-primary w-full py-2.5"
                    >
                      <span>
                        {approving
                          ? "RECORDING PRINCIPAL APPROVAL…"
                          : "AUTHORIZE AGREEMENT →"}
                      </span>
                    </button>
                  )}
              </div>
            )}

            <div className="term-card divide-y divide-[var(--border-subtle)]">
              {negMessages.map((m) => (
                <div key={m.id} className="p-4 sm:p-5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[11px]">
                    <div className="inline-flex items-center gap-2">
                      <MandateSideBadge side={m.actorSide} />
                      <span className="text-[#F2EEE6]">
                        {isLite && m.proposedQuoteGrossRaw
                          ? `${formatTokenUnits(
                              m.proposedQuoteGrossRaw,
                              activeNeg.quoteTokenDecimals
                            )} ${activeNeg.quoteTokenSymbol}`
                          : m.eventCode}
                      </span>
                    </div>
                    <span className="text-[var(--text-muted)]">
                      {isLite
                        ? `Round ${m.roundNumber}`
                        : `ROUND ${m.roundNumber} · ${m.aiMode.toUpperCase()}`}
                    </span>
                  </div>
                  <p className="text-xs text-[#C6CBD3] leading-relaxed">{m.rationalePublic}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
