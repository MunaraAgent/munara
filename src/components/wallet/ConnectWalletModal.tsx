"use client";

import React, { useState } from "react";
import { AlertTriangle, ExternalLink, ShieldCheck, Wallet, X } from "lucide-react";
import { StatusBadge } from "@/components/terminal/TerminalPrimitives";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";

const WALLET_DIRECTORY = [
  {
    id: "phantom",
    name: "Phantom",
    subtitle: "Solana Mainnet · Ed25519 SIWS",
    installUrl: "https://phantom.app",
  },
  {
    id: "solflare",
    name: "Solflare",
    subtitle: "Solana Mainnet · Ed25519 SIWS",
    installUrl: "https://solflare.com",
  },
  {
    id: "backpack",
    name: "Backpack",
    subtitle: "Solana Mainnet · xNFT & OTC",
    installUrl: "https://backpack.app",
  },
] as const;

export function ConnectWalletModal() {
  const {
    walletModalOpen,
    setWalletModalOpen,
    authenticated,
    user,
    quota,
    tokenAccess,
    detectedWallets,
    signInWithBrowserWallet,
    signOut,
  } = useMunaraAuth();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!walletModalOpen) return null;

  const handleConnect = async (walletId: string) => {
    setBusyId(walletId);
    setError(null);
    const res = await signInWithBrowserWallet(walletId);
    if (!res.ok) setError(res.error || "Sign-in failed");
    setBusyId(null);
  };

  const detectedIds = new Set(detectedWallets.map((w) => w.id));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-dialog-title"
    >
      <div className="w-full max-w-lg border border-[var(--border)] bg-[#11141A] text-[#F2EEE6] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
          <div>
            <p className="font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[#C6CBD3]">
              SOLANA MAINNET · SIWS AUTHENTICATION
            </p>
            <h2 id="wallet-dialog-title" className="mt-0.5 text-lg font-medium text-[#F2EEE6]">
              {authenticated ? "Verified Principal Session" : "Connect Solana Wallet"}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setWalletModalOpen(false)}
            className="p-1.5 text-[var(--text-muted)] hover:text-[#F2EEE6] transition-colors"
            aria-label="Close wallet dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {authenticated && user && (
            <div className="border border-[var(--border)] bg-[#171C24] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-xs text-[var(--text-muted)]">
                  ACTIVE PRINCIPAL
                </span>
                <StatusBadge status="Active" label="SIWS VERIFIED · SOLANA" />
              </div>
              <p className="font-mono-tech text-sm text-[#F2EEE6] break-all">
                {user.walletAddress}
              </p>
              {quota && (
                <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[#C6CBD3]">
                  <span>Active Fee Tier</span>
                  <span className="font-mono-tech text-[#F2EEE6]">
                    {quota.tier} ({quota.feeBps} bps)
                  </span>
                </div>
              )}
              {tokenAccess?.blockNumber && (
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)] font-mono-tech">
                  <span>Verified Solana Slot</span>
                  <span>#{tokenAccess.blockNumber.toLocaleString()}</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => void signOut()}
                className="w-full border border-[var(--border)] bg-[#0A0B0F] px-3 py-2 font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3] hover:border-[var(--error)] hover:text-[#F2EEE6] transition-colors"
              >
                Disconnect &amp; Revoke Session
              </button>
            </div>
          )}

          <div className="space-y-2.5">
            {WALLET_DIRECTORY.map((w) => {
              const isDetected = detectedIds.has(w.id);
              const isBusy = busyId === w.id;
              return (
                <div
                  key={w.id}
                  className="flex items-center justify-between border border-[var(--border)] bg-[#171C24] px-4 py-3.5 hover:border-[#F2EEE6] transition-colors"
                >
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void handleConnect(w.id)}
                    className="flex flex-1 items-center justify-between text-left disabled:opacity-50"
                  >
                    <div className="flex items-center gap-3">
                      <Wallet className="h-4 w-4 text-[#C6CBD3]" />
                      <div>
                        <div className="flex items-center gap-2 text-sm font-medium text-[#F2EEE6]">
                          <span>{w.name}</span>
                          {isDetected && (
                            <span className="border border-[#4D8B84]/50 bg-[#4D8B84]/15 px-1.5 py-0.5 font-mono-tech text-[9px] uppercase tracking-wider text-[#90C2BC]">
                              Detected
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">{w.subtitle}</div>
                      </div>
                    </div>
                    <span className="font-mono-tech text-[11px] uppercase tracking-wider text-[#F2EEE6]">
                      {isBusy ? "SIGNING…" : "SIGN IN →"}
                    </span>
                  </button>
                  {!isDetected && (
                    <a
                      href={w.installUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-3 inline-flex items-center gap-1 border-l border-[var(--border-subtle)] pl-3 font-mono-tech text-[10px] uppercase tracking-wider text-[#B08D57] hover:text-[#F2EEE6]"
                    >
                      Install <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              );
            })}

            {detectedIds.has("injected") && (
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void handleConnect("injected")}
                className="w-full flex items-center justify-between border border-[var(--border)] bg-[#171C24] px-4 py-3.5 text-left hover:border-[#F2EEE6] transition-colors disabled:opacity-50"
              >
                <div className="flex items-center gap-3">
                  <Wallet className="h-4 w-4 text-[#C6CBD3]" />
                  <div>
                    <div className="text-sm font-medium text-[#F2EEE6]">
                      Browser Solana Wallet
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Connect injected window.solana provider
                    </div>
                  </div>
                </div>
                <span className="font-mono-tech text-[11px] uppercase tracking-wider text-[#F2EEE6]">
                  {busyId === "injected" ? "SIGNING…" : "SIGN IN →"}
                </span>
              </button>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2.5 border border-[var(--error)]/60 bg-[#171113] p-3 text-xs text-[#E6C5C5]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--error)] mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-start gap-2.5 border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--text-muted)]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#C6CBD3] mt-0.5" />
            <span>
              Signing in uses gasless Ed25519 message verification (SIWS) and never transfers
              tokens or delegates authority. Private keys and seed phrases are never requested.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
