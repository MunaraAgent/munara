"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bot,
  Coins,
  FileCheck2,
  History,
  LayoutDashboard,
  Link2,
  Menu,
  MessageSquareCode,
  PlusSquare,
  RefreshCw,
  Settings,
  Vote,
  X,
} from "lucide-react";
import { BRAND } from "@/config/brand";
import { IS_TOKEN_LIVE } from "@/config/token";
import { MunaraLogo } from "@/components/brand/MunaraLogo";
import { GitHubIcon, XIcon } from "@/components/layout/SiteHeader";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";
import { TerminalProvider, useTerminalWorkspace } from "@/providers/TerminalProvider";
import { shortenAddress } from "@/lib/tokens";
import { TerminalAmbientField } from "@/components/terminal/TerminalVisuals";

const NAV_LINKS = [
  {
    href: "/app",
    label: "Overview",
    liteLabel: "Overview",
    icon: LayoutDashboard,
    badgeKey: null,
    showInLite: true,
  },
  {
    href: "/app/create",
    label: "Create Agent",
    liteLabel: "New Trade",
    icon: PlusSquare,
    badgeKey: null,
    showInLite: true,
  },
  {
    href: "/app/network",
    label: "Agent Network",
    liteLabel: "Live Market",
    icon: Activity,
    badgeKey: null,
    showInLite: true,
  },
  {
    href: "/rfq",
    label: "Shareable RFQ Links",
    liteLabel: "Share Deal Link",
    icon: Link2,
    badgeKey: null,
    showInLite: true,
  },
  {
    href: "/app/agents",
    label: "My Agents",
    liteLabel: "My Agents",
    icon: Bot,
    badgeKey: "agents" as const,
    showInLite: true,
  },
  {
    href: "/app/negotiations",
    label: "Negotiations",
    liteLabel: "Negotiations",
    icon: MessageSquareCode,
    badgeKey: "negotiations" as const,
    showInLite: false,
  },
  {
    href: "/app/deals",
    label: "OTC Deals",
    liteLabel: "Deals",
    icon: FileCheck2,
    badgeKey: "deals" as const,
    showInLite: true,
  },
  {
    href: "/app/history",
    label: "Transaction History",
    liteLabel: "History",
    icon: History,
    badgeKey: null,
    showInLite: true,
  },
  {
    href: "/app/token",
    label: IS_TOKEN_LIVE ? `${BRAND.tokenSymbol} Utility` : "Fee Schedule",
    liteLabel: IS_TOKEN_LIVE ? BRAND.tokenSymbol : "Fee Tiers",
    icon: Coins,
    badgeKey: null,
    showInLite: false,
  },
  {
    href: "/vote",
    label: IS_TOKEN_LIVE ? `${BRAND.tokenSymbol} Governance` : "Protocol Governance",
    liteLabel: IS_TOKEN_LIVE ? `Vote (${BRAND.tokenSymbol})` : "Vote",
    icon: Vote,
    badgeKey: null,
    showInLite: true,
  },
  {
    href: "/app/settings",
    label: "Settings",
    liteLabel: "Settings",
    icon: Settings,
    badgeKey: null,
    showInLite: false,
  },
] as const;

function TerminalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { authenticated, user, diagnostics, setWalletModalOpen } = useMunaraAuth();
  const { uiMode, setUiMode, isLite, workspace, triggerOrchestration, orchestrating } =
    useTerminalWorkspace();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const quota = workspace?.quota;
  const aiReady =
    workspace?.diagnostics.openRouterConfigured ?? diagnostics?.openRouterConfigured ?? true;

  const activeAgentsCount =
    workspace?.agents.filter((a) =>
      ["Active", "Matching", "Negotiating", "Awaiting Approval", "Settling"].includes(
        a.status
      )
    ).length ?? 0;
  const activeNegsCount =
    workspace?.negotiations.filter((n) => n.status === "Active").length ?? 0;
  const openDealsCount =
    workspace?.agreements.filter((a) =>
      ["AwaitingApproval", "ApprovedForEscrow", "Escrowed"].includes(a.status)
    ).length ?? 0;

  const visibleNavLinks = NAV_LINKS.filter((item) => {
    if (!isLite) return true;
    if (item.showInLite) return true;
    // Always show Negotiations in Lite if there is an active negotiation or user is currently on that route
    if (item.href === "/app/negotiations" && activeNegsCount > 0) return true;
    if (pathname.startsWith(item.href)) return true;
    return false;
  });

  return (
    <div className="relative min-h-screen flex flex-col bg-[#0A0B0F] text-[#F2EEE6] overflow-x-clip">
      <TerminalAmbientField />

      {/* Top Architectural Command Header */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border-subtle)] bg-[#0A0B0F]/92 backdrop-blur-md px-4 sm:px-6">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="lg:hidden p-1.5 text-[#C6CBD3] hover:text-[#F2EEE6] transition-colors"
            aria-label="Toggle terminal navigation"
          >
            {sidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <Link href="/" className="flex items-center gap-3">
            <MunaraLogo variant="header" />
          </Link>
          {!isLite && (
            <div className="hidden sm:flex items-center gap-2.5 border-l border-[var(--border)] pl-3.5 font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[#C6CBD3]">
              <span>OTC TERMINAL</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {/* Interface Complexity Switcher: Lite vs Pro */}
          <div
            role="group"
            aria-label="Interface mode"
            className="inline-flex items-center border border-[var(--border)] bg-[#11141A] p-0.5 font-mono-tech text-[11px]"
          >
            <button
              type="button"
              onClick={() => setUiMode("lite")}
              aria-pressed={uiMode === "lite"}
              title="Clean, essential trading view"
              className={`px-2.5 sm:px-3 py-1 uppercase tracking-[0.12em] transition-colors ${
                uiMode === "lite"
                  ? "bg-[#F2EEE6] text-[#0A0B0F] font-medium"
                  : "text-[#C6CBD3] hover:text-[#F2EEE6]"
              }`}
            >
              Lite
            </button>
            <button
              type="button"
              onClick={() => setUiMode("pro")}
              aria-pressed={uiMode === "pro"}
              title="Full protocol telemetry & advanced parameters"
              className={`px-2.5 sm:px-3 py-1 uppercase tracking-[0.12em] transition-colors ${
                uiMode === "pro"
                  ? "bg-[#F2EEE6] text-[#0A0B0F] font-medium"
                  : "text-[#C6CBD3] hover:text-[#F2EEE6]"
              }`}
            >
              Pro
            </button>
          </div>

          {!isLite && authenticated && quota && (
            <div className="hidden md:flex items-center gap-2.5 border border-[var(--border)] bg-[#11141A] px-3.5 py-1.5 font-mono-tech text-[11px]">
              <span className="text-[var(--text-muted)]">TIER</span>
              <span className="text-[#F2EEE6]">{quota.tier}</span>
              <span className="text-[var(--border)]">|</span>
              <span className="text-[#C6CBD3]">{quota.feeBps} BPS</span>
            </div>
          )}

          {!isLite && authenticated && (
            <button
              type="button"
              disabled={orchestrating}
              onClick={() => void triggerOrchestration()}
              className="term-btn-secondary px-3 py-1.5 text-[11px]"
              title="Run deterministic matching and advance active negotiations"
            >
              <RefreshCw
                className={`h-3 w-3 text-[#C6CBD3] ${orchestrating ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">
                {orchestrating ? "Syncing…" : "Sync Engine"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setWalletModalOpen(true)}
            className={
              authenticated
                ? "term-btn-secondary px-3.5 py-1.5 text-xs normal-case tracking-wider"
                : "term-btn-primary px-3.5 sm:px-4 py-1.5 text-xs"
            }
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                authenticated ? "bg-[#4D8B84]" : "bg-[#0A0B0F]"
              }`}
              aria-hidden="true"
            />
            <span>
              {authenticated && user ? shortenAddress(user.walletAddress, 4) : "Connect Wallet"}
            </span>
          </button>
        </div>
      </header>

      <div className="relative z-10 flex flex-1">
        {sidebarOpen && (
          <div
            className="fixed inset-0 top-14 z-20 bg-black/60 lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        <aside
          className={`${
            sidebarOpen ? "fixed inset-y-14 left-0 z-30 flex w-60" : "hidden"
          } lg:static lg:flex ${
            isLite ? "lg:w-56" : "lg:w-64"
          } shrink-0 border-r border-[var(--border-subtle)] bg-[#11141A] flex-col justify-between`}
        >
          <nav className="p-3 space-y-0.5" aria-label="Terminal sections">
            {!isLite && (
              <div className="px-3 pt-1.5 pb-2.5 font-mono-tech text-[9px] uppercase tracking-[0.24em] text-[var(--text-muted)]">
                PROTOCOL MODULES
              </div>
            )}
            {visibleNavLinks.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/app"
                  ? pathname === "/app"
                  : pathname.startsWith(item.href);

              const count =
                item.badgeKey === "agents"
                  ? activeAgentsCount
                  : item.badgeKey === "negotiations"
                  ? activeNegsCount
                  : item.badgeKey === "deals"
                  ? openDealsCount
                  : 0;

              const isPendingBadge =
                item.badgeKey === "negotiations" || item.badgeKey === "deals";

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setSidebarOpen(false)}
                  className={`group relative flex items-center justify-between gap-2 px-3 py-2.5 text-xs transition-colors border-l-2 ${
                    active
                      ? "border-[#F2EEE6] bg-[#171C24] text-[#F2EEE6] font-medium"
                      : "border-transparent text-[#C6CBD3] hover:bg-[#171C24]/60 hover:text-[#F2EEE6]"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon
                      className={`h-4 w-4 shrink-0 transition-colors ${
                        active
                          ? "text-[#F2EEE6]"
                          : "text-[var(--text-muted)] group-hover:text-[#C6CBD3]"
                      }`}
                    />
                    <span>{isLite ? item.liteLabel : item.label}</span>
                  </span>

                  {count > 0 && (
                    <span
                      className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 font-mono-tech text-[10px] leading-none border bg-[#0A0B0F] text-[#F2EEE6] ${
                        isPendingBadge
                          ? "border-[#B08D57]/50"
                          : "border-[#4D8B84]/50"
                      }`}
                    >
                      <span
                        className={
                          isPendingBadge
                            ? "inline-block h-1.5 w-1.5 rotate-45 bg-[#B08D57]"
                            : "h-1.5 w-1.5 rounded-full bg-[#4D8B84]"
                        }
                        aria-hidden="true"
                      />
                      <span>{count}</span>
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-[var(--border-subtle)] p-4 space-y-3 bg-[#0A0B0F]/55">
            {!isLite ? (
              <div className="border border-[var(--border)] bg-[#11141A] p-3 space-y-1.5 font-mono-tech">
                <div className="flex items-center justify-between text-[10px] tracking-[0.14em]">
                  <span className="text-[#C6CBD3]">SOLANA · MAINNET</span>
                  <span className="inline-flex items-center gap-1.5 text-[#F2EEE6]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#4D8B84]" aria-hidden="true" />
                    <span>LIVE</span>
                  </span>
                </div>
                <div className="text-[9px] tracking-[0.14em] text-[var(--text-muted)]">
                  {aiReady ? "ENGINE: BOUNDED CONVERGENCE" : "ENGINE: DETERMINISTIC"}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between font-mono-tech text-[10px] text-[#C6CBD3]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#4D8B84]" aria-hidden="true" />
                  <span>Solana Mainnet</span>
                </span>
                <span className="text-[var(--text-muted)]">0% Slippage</span>
              </div>
            )}

            <div className="flex items-center gap-3 pt-0.5">
              <a
                href={BRAND.links.x}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Munara on X"
                className="text-[var(--text-muted)] hover:text-[#F2EEE6] transition-colors"
              >
                <XIcon className="h-3.5 w-3.5" />
              </a>
              <a
                href={BRAND.links.github}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Munara on GitHub"
                className="text-[var(--text-muted)] hover:text-[#F2EEE6] transition-colors"
              >
                <GitHubIcon className="h-4 w-4" />
              </a>
              <Link
                href="/app/token"
                className="font-mono-tech text-[10px] text-[var(--text-muted)] hover:text-[#F2EEE6] transition-colors"
              >
                {BRAND.tokenSymbol}
              </Link>
              <Link
                href="/docs"
                className="ml-auto font-mono-tech text-[11px] text-[#C6CBD3] hover:text-[#F2EEE6] transition-colors"
              >
                {isLite ? "Docs →" : "Spec →"}
              </Link>
            </div>
          </div>
        </aside>

        <main
          key={pathname}
          className="term-page-enter flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-6xl"
        >
          {children}
        </main>
      </div>
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <TerminalProvider>
      <TerminalShell>{children}</TerminalShell>
    </TerminalProvider>
  );
}
