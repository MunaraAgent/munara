"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Check, Link2, Pause, Play, Plus, XCircle } from "lucide-react";
import { XIcon } from "@/components/layout/SiteHeader";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";
import { useTerminalWorkspace } from "@/providers/TerminalProvider";
import { formatTokenUnits } from "@/lib/math";
import {
  buildRfqShareUrl,
  buildRfqTicketFromAgent,
  buildRfqXIntentUrl,
} from "@/lib/rfqLinks";
import type { AgentRecord } from "@/lib/types";
import {
  MandateSideBadge,
  StatusBadge,
  TerminalAuthGate,
  TerminalSectionHeader,
} from "@/components/terminal/TerminalPrimitives";

export default function MyAgentsPage() {
  const { authenticated, setWalletModalOpen } = useMunaraAuth();
  const { isLite, workspace, refreshWorkspace, pushToast } = useTerminalWorkspace();
  const [filter, setFilter] = useState<"ACTIVE" | "DRAFT_PAUSED" | "CLOSED" | "ALL">("ACTIVE");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyShareLink = (ag: AgentRecord) => {
    const url = buildRfqShareUrl(buildRfqTicketFromAgent(ag));
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url);
    }
    setCopiedId(ag.id);
    pushToast("success", "Shareable OTC Deal Link copied. Send to any counterparty!");
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  if (!authenticated) {
    return (
      <TerminalAuthGate
        title="My Agents"
        description="Sign in via SIWS on Solana Mainnet to inspect and control your private OTC agents."
        onConnect={() => setWalletModalOpen(true)}
      />
    );
  }

  const LIVE_STATUSES = [
    "Active",
    "Matching",
    "Negotiating",
    "Agreement Found",
    "Awaiting Approval",
    "Settling",
  ];
  const agents = workspace?.agents ?? [];
  const filtered = agents
    .filter((a) => {
      if (filter === "ACTIVE") return LIVE_STATUSES.includes(a.status);
      if (filter === "DRAFT_PAUSED") return a.status === "Draft" || a.status === "Paused";
      if (filter === "CLOSED") return ["Completed", "Cancelled", "Expired"].includes(a.status);
      return true;
    })
    .sort((a, b) => {
      const aLive = LIVE_STATUSES.includes(a.status) ? 0 : 1;
      const bLive = LIVE_STATUSES.includes(b.status) ? 0 : 1;
      return aLive - bLive;
    });

  const handleLifecycle = async (agentId: string, action: "ACTIVATE" | "PAUSE" | "CANCEL") => {
    setBusyId(agentId);
    try {
      const res = await fetch(`/api/agents/${agentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast("error", data.error || `Failed to ${action.toLowerCase()} agent`);
      } else if (action === "ACTIVATE" && Number(data.orchestration?.agreementsReached ?? 0) > 0) {
        pushToast("success", "Counterparty matched & deal agreed! Ready in OTC Deals.");
      } else {
        pushToast("success", `Agent ${action.toLowerCase()}d`);
      }
      await refreshWorkspace();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <TerminalSectionHeader
        kicker="AGENT FLEET · SERVER-VALIDATED LIFECYCLE"
        title="My Agents"
        actions={
          <Link href="/app/create" className="term-btn-primary px-4 py-2.5">
            <Plus className="h-3.5 w-3.5" />
            <span>{isLite ? "New Trade" : "New Mandate"}</span>
          </Link>
        }
      />

      <div className="flex flex-wrap gap-2">
        {(
          isLite
            ? ([
                ["ACTIVE", "Active"],
                ["CLOSED", "History"],
                ["ALL", "All"],
              ] as const)
            : ([
                ["ACTIVE", "Live Agents"],
                ["DRAFT_PAUSED", "Draft / Paused"],
                ["CLOSED", "Completed / Closed"],
                ["ALL", "All Mandates"],
              ] as const)
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`px-3.5 py-1.5 ${filter === key ? "term-tab-active" : "term-tab"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="term-card p-10 text-center space-y-4">
          <p className="text-sm text-[#C6CBD3]">
            {isLite ? "No agents in this view yet." : "No configured mandates match this filter."}
          </p>
          <Link href="/app/create" className="term-btn-primary px-5 py-2.5">
            <span>{isLite ? "New Trade →" : "Configure Mandate →"}</span>
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((ag) => (
            <div
              key={ag.id}
              className="term-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <MandateSideBadge side={ag.side} />
                  {isLite ? (
                    <h2 className="font-mono-tech text-base font-medium text-[#F2EEE6]">
                      {formatTokenUnits(ag.quantityRaw, ag.baseTokenDecimals)} {ag.baseTokenSymbol}{" "}
                      <span className="text-[#C6CBD3] text-sm">↔ {ag.quoteTokenSymbol}</span>
                    </h2>
                  ) : (
                    <h2 className="text-base font-medium text-[#F2EEE6]">{ag.name}</h2>
                  )}
                  <StatusBadge status={ag.status} />
                </div>

                <div className="font-mono-tech text-xs text-[#C6CBD3]">
                  {isLite ? (
                    <span>
                      {ag.side === "SELL" ? "Min Net:" : "Max Spend:"}{" "}
                      <strong className="text-[#F2EEE6] font-medium">
                        {formatTokenUnits(ag.limitQuoteRaw, ag.quoteTokenDecimals)}{" "}
                        {ag.quoteTokenSymbol}
                      </strong>
                    </span>
                  ) : (
                    <>
                      {ag.side === "SELL" ? "Selling:" : "Buying:"}{" "}
                      <strong className="text-[#F2EEE6] font-medium">
                        {formatTokenUnits(ag.quantityRaw, ag.baseTokenDecimals)}{" "}
                        {ag.baseTokenSymbol}
                      </strong>{" "}
                      · {ag.side === "SELL" ? "Min Net Receive:" : "Max Total Spend:"}{" "}
                      <strong className="text-[#F2EEE6] font-medium">
                        {formatTokenUnits(ag.limitQuoteRaw, ag.quoteTokenDecimals)}{" "}
                        {ag.quoteTokenSymbol}
                      </strong>{" "}
                      · Curve: {ag.strategy}
                    </>
                  )}
                </div>

                {!isLite && (
                  <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                    {(ag.status === "Active" || ag.status === "Matching") &&
                      "Discovery active (launched scan completed · re-scans hourly & on new orders) · "}
                    Expires: {new Date(ag.expiresAt).toLocaleString()}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!["Settling", "Completed", "Cancelled", "Expired"].includes(ag.status) && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCopyShareLink(ag)}
                      className="term-btn-secondary px-3 py-1.5 text-xs"
                      title="Copy direct shareable OTC deal link"
                    >
                      {copiedId === ag.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                          <span>Link Copied</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3.5 w-3.5 text-[#E2BE84]" />
                          <span>Copy Deal Link</span>
                        </>
                      )}
                    </button>

                    <a
                      href={buildRfqXIntentUrl(buildRfqTicketFromAgent(ag))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="term-btn-secondary px-2.5 py-1.5 text-xs"
                      title="Post OTC Deal Ticket on X"
                    >
                      <XIcon className="h-3 w-3 text-[#C6CBD3]" />
                      <span>Post</span>
                    </a>
                  </>
                )}

                {ag.status === "Negotiating" && (
                  <Link href="/app/negotiations" className="term-btn-secondary px-3.5 py-1.5 text-xs">
                    <span>View Negotiation →</span>
                  </Link>
                )}

                {(ag.status === "Awaiting Approval" || ag.status === "Settling") && (
                  <Link href="/app/deals" className="term-btn-primary px-3.5 py-1.5 text-xs">
                    <span>Open Deal →</span>
                  </Link>
                )}

                {(ag.status === "Draft" || ag.status === "Paused") && (
                  <button
                    type="button"
                    disabled={busyId === ag.id}
                    onClick={() => void handleLifecycle(ag.id, "ACTIVATE")}
                    className="term-btn-primary px-3.5 py-1.5 text-xs"
                  >
                    <Play className="h-3 w-3" />
                    <span>Activate</span>
                  </button>
                )}

                {!isLite &&
                  ["Active", "Matching", "Negotiating", "Awaiting Approval"].includes(
                    ag.status
                  ) && (
                    <button
                      type="button"
                      disabled={busyId === ag.id}
                      onClick={() => void handleLifecycle(ag.id, "PAUSE")}
                      className="term-btn-secondary px-3.5 py-1.5 text-xs"
                    >
                      <Pause className="h-3 w-3" />
                      <span>Pause</span>
                    </button>
                  )}

                {!["Settling", "Completed", "Cancelled"].includes(ag.status) && (
                  <button
                    type="button"
                    disabled={busyId === ag.id}
                    onClick={() => void handleLifecycle(ag.id, "CANCEL")}
                    className="border border-[var(--border)] bg-[#0A0B0F] px-3.5 py-1.5 font-mono-tech text-xs uppercase tracking-wider text-[var(--text-muted)] hover:border-[var(--error)] hover:text-[#E6C5C5] transition-colors inline-flex items-center gap-1.5"
                  >
                    <XCircle className="h-3 w-3" />
                    <span>Cancel</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
