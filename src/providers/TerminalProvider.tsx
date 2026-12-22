"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";
import type { RuntimeDiagnostics } from "@/config/env";
import type {
  AgentRecord,
  AgentSlotEntitlementRecord,
  AgreementRecord,
  AiUsageRecord,
  NegotiationMessageRecord,
  NegotiationRecord,
  OrderRecord,
  PaymentIntentRecord,
  PaymentRecord,
  ProtocolFeeRecord,
  SlotQuotaState,
  TokenAccessRecord,
  TradeRecord,
} from "@/lib/types";

export interface WorkspacePayload {
  quota: SlotQuotaState;
  tokenAccess: TokenAccessRecord;
  agents: AgentRecord[];
  negotiations: NegotiationRecord[];
  messages: NegotiationMessageRecord[];
  agreements: AgreementRecord[];
  orders: OrderRecord[];
  trades: TradeRecord[];
  paymentIntents: PaymentIntentRecord[];
  payments: PaymentRecord[];
  entitlements: AgentSlotEntitlementRecord[];
  protocolFees: ProtocolFeeRecord[];
  aiUsage: AiUsageRecord[];
  protocolConfig: {
    baseFeeBps: number;
    holderFeeBps: number;
    maxFeeBps: number;
    baseAgentLimit: number;
    holderAgentLimit: number;
    intpHolderThreshold: string;
    slotPriceUsdc: string;
    slotDurationDays: number;
    dailyAiBudgetUsd: number;
    intpTokenAddress: string | null;
    otcContractAddress: string | null;
    slotPaymentContractAddress: string | null;
  };
  diagnostics: RuntimeDiagnostics;
}

interface ToastItem {
  id: string;
  tone: "info" | "success" | "error";
  text: string;
}

export type TerminalUiMode = "lite" | "pro";

const UI_MODE_STORAGE_KEY = "munara_ui_mode";

interface TerminalContextValue {
  uiMode: TerminalUiMode;
  setUiMode: (mode: TerminalUiMode) => void;
  isLite: boolean;
  workspace: WorkspacePayload | null;
  loadingWorkspace: boolean;
  refreshWorkspace: (opts?: { refreshIntp?: boolean }) => Promise<void>;
  triggerOrchestration: (negotiationId?: string) => Promise<void>;
  orchestrating: boolean;
  pushToast: (tone: ToastItem["tone"], text: string) => void;
}

const TerminalContext = createContext<TerminalContextValue | null>(null);

export function useTerminalWorkspace() {
  const ctx = useContext(TerminalContext);
  if (!ctx) {
    throw new Error("useTerminalWorkspace must be used within TerminalProvider");
  }
  return ctx;
}

export function TerminalProvider({ children }: { children: React.ReactNode }) {
  const { authenticated, user, refreshSession } = useMunaraAuth();
  const [uiMode, setUiModeState] = useState<TerminalUiMode>("lite");
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [orchestrating, setOrchestrating] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(UI_MODE_STORAGE_KEY);
      if (saved === "lite" || saved === "pro") {
        setUiModeState(saved);
      }
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }, []);

  const setUiMode = useCallback((mode: TerminalUiMode) => {
    setUiModeState(mode);
    try {
      window.localStorage.setItem(UI_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const pushToast = useCallback((tone: ToastItem["tone"], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshWorkspace = useCallback(
    async (opts?: { refreshIntp?: boolean }) => {
      if (!authenticated) {
        setWorkspace(null);
        return;
      }
      setLoadingWorkspace(true);
      try {
        const qs = opts?.refreshIntp ? "?refreshIntp=1" : "";
        const res = await fetch(`/api/workspace${qs}`, { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as WorkspacePayload;
          setWorkspace(data);
        }
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [authenticated]
  );

  useEffect(() => {
    void refreshWorkspace();
  }, [authenticated, user?.id, refreshWorkspace]);

  // Silent background refresh when user has active mandates, negotiations, or pending settlements
  useEffect(() => {
    if (!authenticated) return;
    const hasOpenActivity =
      Boolean(
        workspace?.agents.some((a) =>
          ["Active", "Matching", "Negotiating", "Awaiting Approval", "Settling"].includes(
            a.status
          )
        )
      ) ||
      Boolean(workspace?.negotiations.some((n) => n.status === "Active")) ||
      Boolean(
        workspace?.agreements.some((a) =>
          ["AwaitingApproval", "ApprovedForEscrow", "Escrowed"].includes(a.status)
        )
      );
    if (!hasOpenActivity) return;

    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      fetch("/api/workspace", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data) setWorkspace(data as WorkspacePayload);
        })
        .catch(() => {});
    }, 6000);
    return () => clearInterval(timer);
  }, [authenticated, workspace]);

  const triggerOrchestration = useCallback(
    async (negotiationId?: string) => {
      setOrchestrating(true);
      try {
        const res = await fetch("/api/orchestrate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            negotiationId ? { negotiationId, maxSteps: 1 } : { maxSteps: 12 }
          ),
        });
        const data = await res.json();
        if (!res.ok) {
          pushToast("error", data.error || "Orchestration cycle failed");
        } else if (negotiationId) {
          pushToast("info", `Negotiation step processed (${data.status})`);
        } else {
          pushToast(
            "success",
            `Engine cycle: ${data.matchesCreated ?? 0} matched · ${
              data.agreementsReached ?? 0
            } agreed`
          );
        }
        await Promise.all([refreshWorkspace(), refreshSession()]);
      } finally {
        setOrchestrating(false);
      }
    },
    [pushToast, refreshWorkspace, refreshSession]
  );

  const value = useMemo<TerminalContextValue>(
    () => ({
      uiMode,
      setUiMode,
      isLite: uiMode === "lite",
      workspace,
      loadingWorkspace,
      refreshWorkspace,
      triggerOrchestration,
      orchestrating,
      pushToast,
    }),
    [
      uiMode,
      setUiMode,
      workspace,
      loadingWorkspace,
      refreshWorkspace,
      triggerOrchestration,
      orchestrating,
      pushToast,
    ]
  );

  return (
    <TerminalContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm"
          aria-live="polite"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`border px-4 py-3 font-mono-tech text-xs shadow-2xl flex items-start gap-2.5 ${
                t.tone === "error"
                  ? "border-[var(--error)]/70 bg-[#171113] text-[#F2EEE6]"
                  : t.tone === "success"
                  ? "border-[var(--success)]/65 bg-[#11141A] text-[#F2EEE6]"
                  : "border-[var(--border-strong)] bg-[#171C24] text-[#F2EEE6]"
              }`}
            >
              <span
                className={`mt-0.5 shrink-0 ${
                  t.tone === "error"
                    ? "text-[var(--error)]"
                    : t.tone === "success"
                    ? "text-[var(--success)]"
                    : "text-[#C6CBD3]"
                }`}
                aria-hidden="true"
              >
                {t.tone === "error" ? "✕" : t.tone === "success" ? "✓" : "◦"}
              </span>
              <span>{t.text}</span>
            </div>
          ))}
        </div>
      )}
    </TerminalContext.Provider>
  );
}
