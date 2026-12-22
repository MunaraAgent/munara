"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Vote,
} from "lucide-react";
import { BRAND } from "@/config/brand";
import { SiteHeader, XIcon } from "@/components/layout/SiteHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";
import { shortenAddress } from "@/lib/tokens";
import {
  connectSolanaProvider,
  getPreferredSolanaProvider,
  isValidSolanaAddress,
  signSolanaUtf8Message,
} from "@/lib/solana";
import {
  GOVERNANCE_PROPOSALS,
  MIN_VOTING_POWER_INTP,
  QUORUM_TARGET_INTP,
  aggregateGovernanceState,
  buildGovernanceBallotMessage,
  fetchIntpVotingPowerOnchain,
  type GovernanceProposalView,
  type GovernanceStatePayload,
  type WalletVotingPowerSnapshot,
} from "@/lib/governance";

const SOLANA_EXPLORER_URL = "https://solscan.io";

function formatMnraVotes(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "0";
  if (val >= 1_000_000) {
    return `${(val / 1_000_000).toLocaleString("en-US", {
      minimumFractionDigits: val % 1_000_000 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}M`;
  }
  if (val >= 10_000) {
    return Math.round(val).toLocaleString("en-US");
  }
  return val.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function formatWholeMnra(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "0";
  return Math.floor(val).toLocaleString("en-US");
}

function formatCloseDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
}

function buildProposalShareXUrl(proposal: GovernanceProposalView, chosenLabel?: string): string {
  const link = `https://munara.fun/vote?p=${encodeURIComponent(proposal.id)}`;
  const text = chosenLabel
    ? `Just cast my on-chain ${BRAND.tokenSymbol} governance vote on ${proposal.id}: "${chosenLabel}"\n\n1 ${BRAND.tokenSymbol} = 1 Vote · Zero lockup · Zero gas on Solana Mainnet.\n\nVote live:`
    : `On-chain ${BRAND.tokenSymbol} governance is live on @MunaraAgent (${proposal.id}: ${proposal.title}).\n\n1 ${BRAND.tokenSymbol} = 1 Vote · Zero lockup · Zero gas.\n\nCast your ballot:`;
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`;
}

function VoteWorkspaceInner() {
  const searchParams = useSearchParams();
  const focusedProposalParam = (searchParams.get("p") || "").trim().toUpperCase();

  const { user } = useMunaraAuth();
  const ca = BRAND.intpContractAddress;

  const [govState, setGovState] = useState<GovernanceStatePayload>(() =>
    aggregateGovernanceState([])
  );
  const [loadingState, setLoadingState] = useState<boolean>(true);
  const [connectedWallet, setConnectedWallet] = useState<string>("");
  const [lookupInput, setLookupInput] = useState<string>("");
  const [walletPower, setWalletPower] = useState<WalletVotingPowerSnapshot | null>(null);
  const [checkingPower, setCheckingPower] = useState<boolean>(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const p of GOVERNANCE_PROPOSALS) {
      if (p.options[0]) init[p.id] = p.options[0].id;
    }
    return init;
  });

  const [submittingProposal, setSubmittingProposal] = useState<string | null>(null);
  const [voteFeedback, setVoteFeedback] = useState<{
    proposalId: string;
    kind: "success" | "error";
    message: string;
    chosenLabel?: string;
  } | null>(null);
  const [copiedProposalLink, setCopiedProposalLink] = useState<string | null>(null);

  const activeVoterAddress = useMemo(
    () => (user?.walletAddress || connectedWallet || "").trim(),
    [user?.walletAddress, connectedWallet]
  );

  // Detect passive Solana wallet account without forcing popup on mount
  useEffect(() => {
    if (user?.walletAddress) {
      setConnectedWallet(user.walletAddress.trim());
      return;
    }
    const provider = getPreferredSolanaProvider();
    if (!provider) return;
    if (provider.isConnected && provider.publicKey) {
      const pk = provider.publicKey.toBase58?.() || provider.publicKey.toString();
      if (isValidSolanaAddress(pk)) {
        setConnectedWallet(pk);
        return;
      }
    }
    provider
      .connect({ onlyIfTrusted: true })
      .then((res) => {
        const pk =
          (res && typeof res === "object" && "publicKey" in res && res.publicKey
            ? res.publicKey.toBase58?.() || res.publicKey.toString()
            : provider.publicKey?.toBase58?.() || provider.publicKey?.toString()) || "";
        if (pk && isValidSolanaAddress(pk)) {
          setConnectedWallet(pk);
        }
      })
      .catch(() => {});
  }, [user?.walletAddress]);

  const loadGovernanceState = useCallback(
    async (viewerAddr?: string) => {
      setLoadingState(true);
      try {
        const targetVoter = viewerAddr ?? activeVoterAddress;
        const qs = targetVoter ? `?voter=${encodeURIComponent(targetVoter)}` : "";
        const res = await fetch(`/api/governance${qs}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as GovernanceStatePayload;
        if (data && Array.isArray(data.proposals)) {
          setGovState(data);
          if (data.voterChoices) {
            setSelectedOptions((prev) => ({ ...prev, ...data.voterChoices }));
          }
        }
      } catch {
        // Keep baseline client state if offline
      } finally {
        setLoadingState(false);
      }
    },
    [activeVoterAddress]
  );

  useEffect(() => {
    void loadGovernanceState();
  }, [loadGovernanceState]);

  const inspectWalletVotingPower = useCallback(
    async (targetAddr: string) => {
      const cleaned = targetAddr.trim();
      if (!isValidSolanaAddress(cleaned)) {
        setLookupError("Enter a valid Base58 Solana Mainnet wallet address.");
        return;
      }
      setLookupError(null);
      setCheckingPower(true);
      try {
        const snap = await fetchIntpVotingPowerOnchain(cleaned, {
          intpContractAddress: ca,
        });
        setWalletPower(snap);
      } catch {
        setLookupError(`Could not read live ${BRAND.tokenSymbol} balance from Solana Mainnet RPC.`);
      } finally {
        setCheckingPower(false);
      }
    },
    [ca]
  );

  useEffect(() => {
    if (!activeVoterAddress) return;
    setLookupInput(activeVoterAddress);
    void inspectWalletVotingPower(activeVoterAddress);
  }, [activeVoterAddress, inspectWalletVotingPower]);

  const handleConnectForVoting = async () => {
    setVoteFeedback(null);
    const provider = getPreferredSolanaProvider();
    if (!provider) {
      setLookupError(
        "No Solana browser wallet detected. Install Phantom, Solflare, or Backpack to sign a gasless Ed25519 ballot."
      );
      return;
    }
    try {
      const addr = await connectSolanaProvider(provider);
      if (addr && isValidSolanaAddress(addr)) {
        setConnectedWallet(addr);
        setLookupInput(addr);
        await Promise.all([inspectWalletVotingPower(addr), loadGovernanceState(addr)]);
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : "Wallet connection cancelled.");
    }
  };

  const handleCastVote = async (proposal: GovernanceProposalView) => {
    const optionId = selectedOptions[proposal.id] || proposal.options[0]?.id;
    if (!optionId) return;

    setVoteFeedback(null);
    setSubmittingProposal(proposal.id);

    try {
      const provider = getPreferredSolanaProvider();
      if (!provider) {
        setVoteFeedback({
          proposalId: proposal.id,
          kind: "error",
          message:
            "Browser Solana wallet required (Phantom, Solflare, or Backpack) to sign an Ed25519 ballot.",
        });
        return;
      }

      const voterAddress = await connectSolanaProvider(provider);
      if (!voterAddress || !isValidSolanaAddress(voterAddress)) {
        setVoteFeedback({
          proposalId: proposal.id,
          kind: "error",
          message: "Wallet did not return an active Solana Mainnet public key.",
        });
        return;
      }

      setConnectedWallet(voterAddress);
      setLookupInput(voterAddress);

      const timestampIso = new Date().toISOString();
      const message = buildGovernanceBallotMessage({
        proposalId: proposal.id,
        optionId,
        voterAddress,
        timestampIso,
      });

      const signature = await signSolanaUtf8Message(provider, message);

      const res = await fetch("/api/governance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: proposal.id,
          optionId,
          voterAddress,
          message,
          signature,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data?.error === "INSUFFICIENT_INTP_VOTING_POWER") {
          const cur = Number(data?.currentBalanceIntp) || 0;
          setVoteFeedback({
            proposalId: proposal.id,
            kind: "error",
            message: ca
              ? `Minimum ${MIN_VOTING_POWER_INTP.toLocaleString("en-US")} ${BRAND.tokenSymbol} required to vote (wallet holds ${formatWholeMnra(cur)} ${BRAND.tokenCode}).`
              : `Minimum 0.10 SOL funded balance required on Solana Mainnet to cast a signed principal ballot.`,
          });
        } else {
          setVoteFeedback({
            proposalId: proposal.id,
            kind: "error",
            message: data?.error || "Ballot verification failed.",
          });
        }
        return;
      }

      if (data?.state) {
        setGovState(data.state as GovernanceStatePayload);
      } else {
        await loadGovernanceState(voterAddress);
      }
      void inspectWalletVotingPower(voterAddress);

      const chosenOpt = proposal.options.find((o) => o.id === optionId);
      const castWeight = Number(data?.vote?.votingPowerIntp) || walletPower?.votingPowerIntp || 0;

      setVoteFeedback({
        proposalId: proposal.id,
        kind: "success",
        chosenLabel: chosenOpt?.label || optionId,
        message: `Verified on-chain ballot recorded: ${formatWholeMnra(castWeight)} ${BRAND.tokenCode} weight cast for "${chosenOpt?.label || optionId}".`,
      });
    } catch (err) {
      setVoteFeedback({
        proposalId: proposal.id,
        kind: "error",
        message: err instanceof Error ? err.message : "Signature cancelled or rejected.",
      });
    } finally {
      setSubmittingProposal(null);
    }
  };

  const handleCopyProposalLink = (proposalId: string) => {
    const url = `https://munara.fun/vote?p=${encodeURIComponent(proposalId)}`;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url);
    }
    setCopiedProposalLink(proposalId);
    window.setTimeout(() => setCopiedProposalLink(null), 2000);
  };

  const orderedProposals = useMemo(() => {
    if (!focusedProposalParam) return govState.proposals;
    return [...govState.proposals].sort((a, b) => {
      if (a.id === focusedProposalParam) return -1;
      if (b.id === focusedProposalParam) return 1;
      return 0;
    });
  }, [govState.proposals, focusedProposalParam]);

  return (
    <div className="space-y-8">
      {/* 1. Live Governance Telemetry + On-Chain Wallet Voting Power Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Protocol Governance Stats + Rules */}
        <div className="lg:col-span-5 border border-[var(--border)] bg-[#0E1117] p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tech text-[11px] uppercase tracking-[0.18em] text-[#B08D57]">
                GOVERNANCE PARAMETERS · SOLANA MAINNET
              </span>
              <button
                type="button"
                onClick={() => void loadGovernanceState()}
                className="inline-flex items-center gap-1.5 border border-[var(--border-subtle)] bg-[#0A0B0F] px-2.5 py-1 font-mono-tech text-[10px] uppercase tracking-wider text-[#C6CBD3] hover:text-[#F2EEE6] transition-colors"
              >
                <RefreshCw className={`h-3 w-3 ${loadingState ? "animate-spin" : ""}`} />
                <span>Sync</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 font-mono-tech">
              <div className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  ACTIVE PROPOSALS
                </div>
                <div className="mt-1 text-2xl font-semibold text-[#F2EEE6]">
                  {govState.proposals.filter((p) => p.status === "ACTIVE").length}
                </div>
                <div className="mt-0.5 text-[10px] text-[#4D8B84]">MIP-01 · MIP-02 · MIP-03</div>
              </div>

              <div className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  VOTING WEIGHT RULE
                </div>
                <div className="mt-1 text-2xl font-semibold text-[#B08D57]">1 : 1</div>
                <div className="mt-0.5 text-[10px] text-[#C6CBD3]">
                  1 {BRAND.tokenSymbol} = 1 VOTE
                </div>
              </div>

              <div className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  TOTAL WEIGHT CAST
                </div>
                <div className="mt-1 text-xl font-semibold text-[#F2EEE6]">
                  {formatMnraVotes(govState.totalVotingPowerCastIntp)}{" "}
                  <span className="text-xs font-normal text-[#C6CBD3]">{BRAND.tokenCode}</span>
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  {govState.totalUniqueVoters} verified{" "}
                  {govState.totalUniqueVoters === 1 ? "wallet" : "wallets"}
                </div>
              </div>

              <div className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  LOCKUP &amp; GAS COST
                </div>
                <div className="mt-1 text-xl font-semibold text-[#4ADE80]">0 LOCK · $0 GAS</div>
                <div className="mt-0.5 text-[10px] text-[#C6CBD3]">Ed25519 Signature</div>
              </div>
            </div>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-4 space-y-2 font-mono-tech text-[11px] text-[#C6CBD3]">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-muted)]">Min Eligibility Threshold</span>
              <span className="text-[#F2EEE6]">
                {MIN_VOTING_POWER_INTP.toLocaleString("en-US")} {BRAND.tokenSymbol}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-muted)]">Proposal Quorum Target</span>
              <span className="text-[#F2EEE6]">
                {QUORUM_TARGET_INTP.toLocaleString("en-US")} {BRAND.tokenSymbol}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-muted)]">Balance Verification</span>
              <span className="text-[#4D8B84]">Live Solana Mainnet RPC (SPL)</span>
            </div>
          </div>
        </div>

        {/* Right: Wallet Voting Power Inspector & Direct Connect */}
        <div className="lg:col-span-7 border border-[#B08D57]/45 bg-[linear-gradient(160deg,rgba(20,24,33,0.95)_0%,rgba(10,12,17,0.98)_100%)] p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-2 font-mono-tech text-[11px] uppercase tracking-[0.18em] text-[#B08D57]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>LIVE ON-CHAIN VOTING POWER VERIFIER</span>
                </div>
                <h2 className="mt-1 text-xl font-medium text-[#F2EEE6]">
                  Self-Custody Ballot Power. Tokens Never Leave Your Wallet.
                </h2>
              </div>

              {activeVoterAddress ? (
                <div className="inline-flex items-center gap-2 border border-[#4D8B84]/50 bg-[#0A0B0F] px-3 py-1.5 font-mono-tech text-xs text-[#F2EEE6]">
                  <span className="h-2 w-2 rounded-full bg-[#4ADE80]" />
                  <span>{shortenAddress(activeVoterAddress, 4)}</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleConnectForVoting()}
                  className="inline-flex items-center gap-2 bg-[#F2EEE6] px-4 py-2 font-mono-tech text-xs font-medium uppercase tracking-wider text-[#0A0B0F] hover:bg-white transition-colors"
                >
                  <Vote className="h-3.5 w-3.5" />
                  <span>Connect Wallet to Vote</span>
                </button>
              )}
            </div>

            {/* Any-wallet live RPC lookup input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void inspectWalletVotingPower(lookupInput);
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  placeholder={`Connect wallet or paste any Base58 Solana address to inspect ${BRAND.tokenSymbol} voting power`}
                  aria-label="Inspect Solana Mainnet wallet voting power"
                  className="w-full border border-[var(--border)] bg-[#0A0B0F] pl-9 pr-3.5 py-2.5 font-mono-tech text-xs text-[#F2EEE6] placeholder:text-[var(--text-muted)] focus:border-[#B08D57] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={checkingPower}
                className="border border-[var(--border)] bg-[#141923] px-4 py-2.5 font-mono-tech text-xs uppercase tracking-wider text-[#F2EEE6] hover:border-[#C6CBD3] transition-colors shrink-0"
              >
                {checkingPower ? "Reading RPC..." : "Check Power"}
              </button>
            </form>

            {lookupError && (
              <div className="border border-[#E0856E]/40 bg-[#E0856E]/10 px-3.5 py-2.5 font-mono-tech text-xs text-[#F2B8A8]">
                {lookupError}
              </div>
            )}
          </div>

          {walletPower ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--border-subtle)] font-mono-tech">
              <div className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  LIVE WALLET VOTING POWER
                </div>
                <div className="mt-1 text-xl font-semibold text-[#F2EEE6]">
                  {formatWholeMnra(walletPower.votingPowerIntp)}{" "}
                  <span className="text-xs font-normal text-[#B08D57]">{BRAND.tokenCode}</span>
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  {shortenAddress(walletPower.walletAddress, 4)}
                  {walletPower.blockNumber
                    ? ` · Slot #${walletPower.blockNumber.toLocaleString("en-US")}`
                    : ""}
                </div>
              </div>

              <div className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  BALLOT STATUS
                </div>
                <div
                  className={`mt-1 text-sm font-semibold ${
                    walletPower.eligibleToVote ? "text-[#4ADE80]" : "text-[#E0856E]"
                  }`}
                >
                  {walletPower.eligibleToVote
                    ? "✓ ELIGIBLE TO VOTE"
                    : `NEED ${MIN_VOTING_POWER_INTP.toLocaleString("en-US")}+ ${BRAND.tokenCode}`}
                </div>
                <div className="mt-1 text-[10px] text-[#C6CBD3]">
                  {walletPower.quorumContributionPct.toFixed(2)}% of single-proposal quorum
                </div>
              </div>

              <div className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  PROTOCOL FEE TIER
                </div>
                <div
                  className={`mt-1 text-sm font-semibold ${
                    walletPower.isHolderTier ? "text-[#B08D57]" : "text-[#C6CBD3]"
                  }`}
                >
                  {walletPower.isHolderTier ? "HOLDER TIER (10 BPS)" : "STANDARD (20 BPS)"}
                </div>
                <div className="mt-1 text-[10px] text-[var(--text-muted)]">
                  {walletPower.isHolderTier
                    ? "50% OTC fee cut + 10 agent slots active"
                    : `Hold ${BRAND.intpThresholdHuman}+ ${BRAND.tokenCode} for 50% fee cut`}
                </div>
              </div>
            </div>
          ) : (
            <div className="border-t border-[var(--border-subtle)] pt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
              <span>
                Connect Phantom, Solflare, or Backpack or paste any Solana Mainnet address above to read live{" "}
                <strong className="text-[#F2EEE6]">{BRAND.tokenSymbol}</strong> voting weight straight
                from Solana RPC.
              </span>
              <div className="flex items-center gap-2.5">
                <Link
                  href="/rfq"
                  className="font-mono-tech text-xs text-[#C6CBD3] hover:text-[#F2EEE6] underline underline-offset-4"
                >
                  Buy Block OTC (/rfq)
                </Link>
                {ca && BRAND.tokenBuyUrl ? (
                  <a
                    href={BRAND.tokenBuyUrl}
                    target="_blank"
                    rel="noopener"
                    className="inline-flex items-center gap-1.5 border border-[#B08D57]/60 bg-[#B08D57]/15 px-3 py-1.5 font-mono-tech text-xs text-[#F2EEE6] hover:bg-[#B08D57]/25 transition-colors"
                  >
                    <span>{BRAND.tokenBuyLabel}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. Live Active Governance Proposals (MIP-01, MIP-02, MIP-03) */}
      <section className="space-y-6" aria-label="Active Governance Proposals">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-2.5 font-mono-tech text-xs uppercase tracking-[0.2em] text-[#F2EEE6]">
            <Sparkles className="h-3.5 w-3.5 text-[#B08D57]" />
            <span>ACTIVE PROTOCOL IMPROVEMENT PROPOSALS (EPOCH 01)</span>
          </div>
          <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">
            SELECT AN OPTION &amp; SIGN ED25519 BALLOT · VOTES CAN BE UPDATED UNTIL CLOSE
          </span>
        </div>

        <div className="grid grid-cols-1 gap-6">
          {orderedProposals.map((proposal) => {
            const selectedOptId = selectedOptions[proposal.id] || proposal.options[0]?.id || "";
            const existingVoterChoice = govState.voterChoices?.[proposal.id];
            const isHighlighted = focusedProposalParam === proposal.id;
            const isSubmitting = submittingProposal === proposal.id;
            const feedback =
              voteFeedback?.proposalId === proposal.id ? voteFeedback : null;

            return (
              <article
                key={proposal.id}
                id={proposal.id}
                className={`border bg-[#0D1016] p-6 sm:p-7 space-y-6 transition-colors ${
                  isHighlighted
                    ? "border-[#B08D57] shadow-[0_0_40px_rgba(176,141,87,0.12)]"
                    : "border-[var(--border)]"
                }`}
              >
                {/* Proposal Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
                  <div className="space-y-2 max-w-3xl">
                    <div className="flex flex-wrap items-center gap-2.5 font-mono-tech text-[11px]">
                      <span className="border border-[#B08D57]/60 bg-[#B08D57]/15 px-2.5 py-0.5 text-[#F2EEE6] font-medium tracking-wider">
                        {proposal.code}
                      </span>
                      <span className="border border-[var(--border-subtle)] bg-[#0A0B0F] px-2.5 py-0.5 text-[#C6CBD3] tracking-wider">
                        {proposal.category}
                      </span>
                      <span className="inline-flex items-center gap-1.5 border border-[#4D8B84]/50 bg-[#4D8B84]/12 px-2.5 py-0.5 text-[#6EE7B7] tracking-wider">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#4ADE80]" />
                        <span>VOTING OPEN · CLOSES {formatCloseDate(proposal.closesAtIso).toUpperCase()}</span>
                      </span>
                    </div>

                    <h3 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#F2EEE6]">
                      {proposal.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-[#C6CBD3]">{proposal.summary}</p>
                  </div>

                  {/* Share & Link Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopyProposalLink(proposal.id)}
                      className="inline-flex items-center gap-1.5 border border-[var(--border)] bg-[#12161F] px-3 py-1.5 font-mono-tech text-[11px] text-[#C6CBD3] hover:text-[#F2EEE6] hover:border-[#C6CBD3] transition-colors"
                    >
                      {copiedProposalLink === proposal.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                          <span>Link Copied</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3.5 w-3.5" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>

                    <a
                      href={buildProposalShareXUrl(proposal)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 border border-[var(--border)] bg-[#12161F] px-3 py-1.5 font-mono-tech text-[11px] text-[#C6CBD3] hover:text-[#F2EEE6] hover:border-[#C6CBD3] transition-colors"
                    >
                      <XIcon className="h-3 w-3" />
                      <span>Post</span>
                    </a>
                  </div>
                </div>

                {/* Quorum & Total Tally Strip */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-xs">
                    <span className="text-[#C6CBD3]">
                      TOTAL CAST:{" "}
                      <strong className="text-[#F2EEE6]">
                        {formatWholeMnra(proposal.totalVotesIntp)} {BRAND.tokenSymbol}
                      </strong>{" "}
                      ({proposal.totalVoters}{" "}
                      {proposal.totalVoters === 1 ? "voter" : "voters"})
                    </span>
                    <span className="text-[var(--text-muted)]">
                      QUORUM PROGRESS:{" "}
                      <strong className="text-[#B08D57]">{proposal.quorumPct.toFixed(1)}%</strong>{" "}
                      OF {formatMnraVotes(proposal.quorumIntp)} {BRAND.tokenCode}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-[#080A0E] border border-[var(--border-subtle)] overflow-hidden">
                    <div
                      style={{
                        width: `${proposal.totalVotesIntp > 0 ? Math.max(2, proposal.quorumPct) : 0}%`,
                      }}
                      className="h-full bg-[#B08D57] transition-all duration-500"
                    />
                  </div>
                </div>

                {/* Options List */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {proposal.options.map((opt) => {
                    const isSelected = selectedOptId === opt.id;
                    const isMyCurrentBallot = existingVoterChoice === opt.id;

                    return (
                      <div
                        key={opt.id}
                        role="button"
                        tabIndex={0}
                        onClick={() =>
                          setSelectedOptions((prev) => ({ ...prev, [proposal.id]: opt.id }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedOptions((prev) => ({ ...prev, [proposal.id]: opt.id }));
                          }
                        }}
                        className={`cursor-pointer border p-4 transition-all flex flex-col justify-between gap-3.5 ${
                          isSelected
                            ? "border-[#F2EEE6] bg-[#141923]"
                            : "border-[var(--border-subtle)] bg-[#0A0C11] hover:border-[#C6CBD3]/45"
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-center gap-2.5">
                              <span
                                className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                  isSelected
                                    ? "border-[#F2EEE6] bg-[#F2EEE6]"
                                    : "border-[#C6CBD3]/50 bg-transparent"
                                }`}
                              >
                                {isSelected && (
                                  <span className="h-1.5 w-1.5 rounded-full bg-[#0A0B0F]" />
                                )}
                              </span>
                              <span className="font-medium text-base text-[#F2EEE6]">
                                {opt.label}
                              </span>
                            </div>

                            <span className="font-mono-tech text-sm font-semibold text-[#F2EEE6] shrink-0">
                              {opt.sharePct.toFixed(1)}%
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pl-6 font-mono-tech text-[10px]">
                            <span className="border border-[var(--border-subtle)] bg-[#0E1117] px-2 py-0.5 text-[#B08D57] tracking-wider">
                              {opt.badge}
                            </span>
                            {opt.isLeading && (
                              <span className="border border-[#4D8B84]/50 bg-[#4D8B84]/15 px-2 py-0.5 text-[#6EE7B7] tracking-wider">
                                LEADING
                              </span>
                            )}
                            {isMyCurrentBallot && (
                              <span className="border border-[#F2EEE6]/40 bg-[#F2EEE6]/12 px-2 py-0.5 text-[#F2EEE6] tracking-wider">
                                YOUR BALLOT ✓
                              </span>
                            )}
                            {opt.contractAddress && (
                              <a
                                href={`${SOLANA_EXPLORER_URL}/token/${opt.contractAddress}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[#F2EEE6] transition-colors"
                              >
                                <span>{shortenAddress(opt.contractAddress, 4)}</span>
                                <ArrowUpRight className="h-2.5 w-2.5" />
                              </a>
                            )}
                          </div>

                          <p className="pl-6 text-xs leading-relaxed text-[var(--text-muted)]">
                            {opt.description}
                          </p>
                        </div>

                        <div className="pl-6 space-y-1.5">
                          <div className="h-1.5 w-full bg-[#07090D] border border-[var(--border-subtle)] overflow-hidden">
                            <div
                              style={{
                                width: `${opt.votesIntp > 0 ? Math.max(3, opt.sharePct) : 0}%`,
                              }}
                              className={`h-full transition-all duration-500 ${
                                opt.isLeading ? "bg-[#4D8B84]" : "bg-[#C6CBD3]"
                              }`}
                            />
                          </div>
                          <div className="flex items-center justify-between font-mono-tech text-[11px] text-[var(--text-muted)]">
                            <span>
                              {formatWholeMnra(opt.votesIntp)} {BRAND.tokenCode}
                            </span>
                            <span>
                              {opt.voterCount} {opt.voterCount === 1 ? "wallet" : "wallets"}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Feedback Banner after Vote */}
                {feedback && (
                  <div
                    className={`border p-4 flex flex-wrap items-center justify-between gap-3 font-mono-tech text-xs ${
                      feedback.kind === "success"
                        ? "border-[#4D8B84]/60 bg-[#4D8B84]/12 text-[#A7F3D0]"
                        : "border-[#E0856E]/50 bg-[#E0856E]/12 text-[#F2B8A8]"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      {feedback.kind === "success" && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4ADE80]" />
                      )}
                      <span>{feedback.message}</span>
                    </div>

                    {feedback.kind === "success" ? (
                      <a
                        href={buildProposalShareXUrl(proposal, feedback.chosenLabel)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 border border-[#F2EEE6]/40 bg-[#0A0B0F] px-3 py-1.5 text-[11px] uppercase tracking-wider text-[#F2EEE6] hover:border-[#F2EEE6] transition-colors"
                      >
                        <XIcon className="h-3 w-3" />
                        <span>Share My Vote on X</span>
                      </a>
                    ) : ca && BRAND.tokenBuyUrl ? (
                      <a
                        href={BRAND.tokenBuyUrl}
                        target="_blank"
                        rel="noopener"
                        className="inline-flex items-center gap-1.5 border border-[#B08D57] bg-[#B08D57]/20 px-3 py-1.5 text-[11px] uppercase tracking-wider text-[#F2EEE6]"
                      >
                        <span>{BRAND.tokenBuyLabel}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : null}
                  </div>
                )}

                {/* Ivory Action Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-4">
                  <div className="font-mono-tech text-xs text-[var(--text-muted)]">
                    Selected:{" "}
                    <strong className="text-[#F2EEE6]">
                      {proposal.options.find((o) => o.id === selectedOptId)?.label}
                    </strong>{" "}
                    · Gasless Ed25519 signature (0 SOL gas)
                  </div>

                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleCastVote(proposal)}
                    className="inline-flex items-center justify-center gap-2.5 bg-[#F2EEE6] px-6 py-3 font-mono-tech text-xs font-semibold uppercase tracking-[0.14em] text-[#0A0B0F] hover:bg-white disabled:opacity-60 transition-colors shrink-0"
                  >
                    <Vote className="h-4 w-4" />
                    <span>
                      {isSubmitting
                        ? "Awaiting Wallet Signature..."
                        : existingVoterChoice
                          ? existingVoterChoice === selectedOptId
                            ? "Refresh Signed Ballot Weight →"
                            : "Update Signed Vote →"
                          : "Sign & Cast Gasless Vote →"}
                    </span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 3. Live Cryptographic Ballot Audit Ledger */}
      <section className="border border-[var(--border)] bg-[#0D1016] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3.5">
          <div>
            <div className="font-mono-tech text-[11px] uppercase tracking-[0.18em] text-[#B08D57]">
              CRYPTOGRAPHIC AUDIT LOG · ED25519 SIGNMESSAGE
            </div>
            <h3 className="mt-0.5 text-lg font-medium text-[#F2EEE6]">
              Recent Verified On-Chain Ballots
            </h3>
          </div>
          <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">
            EVERY BALLOT VERIFIED AGAINST SOLANA MAINNET RPC
          </span>
        </div>

        {govState.recentBallots.length === 0 ? (
          <div className="border border-[var(--border-subtle)] bg-[#090B10] p-8 text-center space-y-2">
            <div className="font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3]">
              EPOCH 01 BALLOT BOX OPEN · AWAITING FIRST SIGNED HOLDER BALLOT
            </div>
            <p className="text-xs text-[var(--text-muted)] max-w-xl mx-auto">
              Select an option on any proposal above and click{" "}
              <strong className="text-[#F2EEE6]">Sign &amp; Cast Gasless Vote</strong> to record the
              first cryptographically signed {BRAND.tokenSymbol} holder ballot on Solana Mainnet.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono-tech text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-2.5 pr-4">VOTER WALLET</th>
                  <th className="py-2.5 px-4">PROPOSAL</th>
                  <th className="py-2.5 px-4">SELECTED OPTION</th>
                  <th className="py-2.5 px-4 text-right">VERIFIED WEIGHT</th>
                  <th className="py-2.5 pl-4 text-right">SIGNATURE PROOF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {govState.recentBallots.map((b) => (
                  <tr key={`${b.proposalId}-${b.voterAddress}`} className="text-[#C6CBD3]">
                    <td className="py-3 pr-4">
                      <a
                        href={`${SOLANA_EXPLORER_URL}/account/${b.voterAddress}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#F2EEE6] hover:text-[#B08D57] transition-colors"
                      >
                        <span>{shortenAddress(b.voterAddress, 4)}</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    </td>
                    <td className="py-3 px-4 text-[#B08D57]">{b.proposalId}</td>
                    <td className="py-3 px-4 text-[#F2EEE6]">{b.optionLabel}</td>
                    <td className="py-3 px-4 text-right text-[#4ADE80]">
                      {formatWholeMnra(b.votingPowerIntp)} {BRAND.tokenCode}
                    </td>
                    <td className="py-3 pl-4 text-right text-[var(--text-muted)]">
                      {b.signaturePreview}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function GovernanceVotePage() {
  const [copiedCa, setCopiedCa] = useState(false);
  const ca = BRAND.intpContractAddress;

  const handleCopyCa = () => {
    if (!ca) return;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(ca);
    }
    setCopiedCa(true);
    window.setTimeout(() => setCopiedCa(false), 2000);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#07080B] text-[#F2EEE6]">
      <SiteHeader />

      <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-8 lg:px-12 py-10 sm:py-14 space-y-10">
        {/* Top Hero Banner */}
        <section className="space-y-4 border-b border-[var(--border-subtle)] pb-8">
          <div className="inline-flex items-center gap-2.5 font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#B08D57]">
            <span className="h-2 w-2 rounded-full bg-[#B08D57] shadow-[0_0_10px_#B08D57]" />
            <span>EPOCH 01 · LIVE HOLDER GOVERNANCE · 1 {BRAND.tokenSymbol} = 1 VOTE</span>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-3 max-w-3xl">
              <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight text-[#F2EEE6]">
                {BRAND.tokenSymbol} Protocol Governance.
              </h1>
              <p className="text-sm sm:text-base leading-relaxed text-[#C6CBD3]">
                Holders steer Munara Liquidity Desk listings, fee rebate schedules, and
                terminal execution upgrades directly from self-custody.{" "}
                <strong className="text-[#F2EEE6]">Zero token lockup and zero gas fees</strong> via
                cryptographic Ed25519 signatures verified live against Solana Mainnet RPC.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                href="/app/token"
                className="inline-flex items-center gap-2 border border-[var(--border)] bg-[#11151E] px-4 py-2.5 font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3] hover:text-[#F2EEE6] hover:border-[#C6CBD3] transition-colors"
              >
                <span>{BRAND.tokenSymbol} Tokenomics</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/rfq"
                className="inline-flex items-center gap-2 border border-[#B08D57]/60 bg-[#B08D57]/16 px-4 py-2.5 font-mono-tech text-xs uppercase tracking-wider text-[#F2EEE6] hover:bg-[#B08D57]/26 transition-colors"
              >
                <span>Zero-Slippage OTC (/rfq)</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </section>

        <Suspense
          fallback={
            <div className="border border-[var(--border-subtle)] bg-[#0E1117] p-10 text-center font-mono-tech text-xs text-[var(--text-muted)]">
              Loading live {BRAND.tokenSymbol} governance proposals...
            </div>
          }
        >
          <VoteWorkspaceInner />
        </Suspense>

        {ca ? (
          <section className="border border-[var(--border-subtle)] bg-[#0C0F15] p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                OFFICIAL {BRAND.tokenSymbol} GOVERNANCE &amp; UTILITY TOKEN (SOLANA MAINNET) · 1{" "}
                {BRAND.tokenSymbol} = 1 VOTE · ZERO LOCKUP
              </div>
              <div className="mt-1 font-mono-tech text-sm text-[#F2EEE6] select-all break-all">
                {ca}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleCopyCa}
                className="inline-flex items-center gap-2 border border-[var(--border)] bg-[#11151E] px-3.5 py-2 font-mono-tech text-xs text-[#F2EEE6] hover:border-[#C6CBD3] transition-colors"
              >
                {copiedCa ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#4ADE80]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[#C6CBD3]" />
                    <span>Copy CA</span>
                  </>
                )}
              </button>

              {BRAND.tokenBuyUrl ? (
                <a
                  href={BRAND.tokenBuyUrl}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-2 border border-[#B08D57] bg-[#B08D57]/18 px-4 py-2 font-mono-tech text-xs uppercase tracking-wider text-[#F2EEE6] hover:bg-[#B08D57]/28 transition-colors"
                >
                  <span>{BRAND.tokenBuyLabel}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
            </div>
          </section>
        ) : null}
      </main>

      <SiteFooter />
    </div>
  );
}
