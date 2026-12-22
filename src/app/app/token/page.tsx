"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Calculator,
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Vote,
  Zap,
} from "lucide-react";
import { BRAND } from "@/config/brand";
import { PUBLIC_ENV } from "@/config/env";
import { IS_TOKEN_LIVE } from "@/config/token";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";
import { useTerminalWorkspace } from "@/providers/TerminalProvider";
import { formatTokenUnits } from "@/lib/math";
import { shortenAddress } from "@/lib/tokens";
import {
  BASELINE_INTP_TELEMETRY,
  SOLANA_EXPLORER_URL,
  computeHolderTierRoi,
  fetchLiveIntpTokenomics,
  formatIntpCompact,
  formatIntpExactWhole,
  formatMicroUsdPrice,
  type IntpOnchainTelemetry,
} from "@/lib/protocolTelemetry";
import { TerminalSectionHeader } from "@/components/terminal/TerminalPrimitives";

const VOLUME_PRESETS_USD = [500, 2_500, 10_000, 50_000, 100_000, 250_000] as const;

function parseNumericTokenString(val: string | number | undefined, fallback: number): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  if (!val) return fallback;
  const cleaned = Number(String(val).replace(/,/g, "").trim());
  return Number.isFinite(cleaned) && cleaned > 0 ? cleaned : fallback;
}

function formatUsd(amount: number, digits = 2): string {
  if (!Number.isFinite(amount)) return "$0.00";
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export default function TokenUtilityPage() {
  const { authenticated, setWalletModalOpen } = useMunaraAuth();
  const { workspace, refreshWorkspace, pushToast } = useTerminalWorkspace();

  const [refreshing, setRefreshing] = useState(false);
  const [copiedCa, setCopiedCa] = useState(false);
  const [telemetry, setTelemetry] = useState<IntpOnchainTelemetry>(BASELINE_INTP_TELEMETRY);
  const [rpcLoading, setRpcLoading] = useState(false);
  const [calcVolumeUsd, setCalcVolumeUsd] = useState<number>(10_000);

  const cfg = workspace?.protocolConfig;
  const access = workspace?.tokenAccess;
  const activeAssetCa = IS_TOKEN_LIVE
    ? BRAND.intpContractAddress || cfg?.intpTokenAddress || ""
    : "";
  const isLiveAsset = IS_TOKEN_LIVE && Boolean(activeAssetCa);

  const loadOnchainTelemetry = useCallback(async () => {
    setRpcLoading(true);
    try {
      const live = await fetchLiveIntpTokenomics(activeAssetCa);
      setTelemetry(live);
    } finally {
      setRpcLoading(false);
    }
  }, [activeAssetCa]);

  useEffect(() => {
    void loadOnchainTelemetry();
    const timer = window.setInterval(() => {
      void loadOnchainTelemetry();
    }, 25_000);
    return () => window.clearInterval(timer);
  }, [loadOnchainTelemetry]);

  const handleCopyCa = () => {
    if (!activeAssetCa) return;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(activeAssetCa);
    }
    setCopiedCa(true);
    window.setTimeout(() => setCopiedCa(false), 2000);
  };

  const handleRefreshOnchain = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        loadOnchainTelemetry(),
        authenticated ? refreshWorkspace({ refreshIntp: true }) : Promise.resolve(),
      ]);
      pushToast(
        "info",
        isLiveAsset
          ? `Synced live ${BRAND.tokenSymbol} telemetry from Solana Mainnet RPC`
          : "Synced live Solana Mainnet RPC slot telemetry"
      );
    } finally {
      setRefreshing(false);
    }
  };

  const holderThresholdTokens = useMemo(
    () => parseNumericTokenString(cfg?.intpHolderThreshold, 10_000),
    [cfg?.intpHolderThreshold]
  );

  const userBalanceUnits = useMemo(() => {
    if (!authenticated || !access?.isVerifiedOnchain || !access.intpBalanceRaw) return 0;
    try {
      const raw = BigInt(access.intpBalanceRaw);
      return Number(raw / 10n ** 6n) + Number(raw % 10n ** 6n) / 1e6;
    } catch {
      return 0;
    }
  }, [authenticated, access]);

  const roi = useMemo(
    () =>
      computeHolderTierRoi({
        tradeVolumeUsd: calcVolumeUsd,
        intpSpotUsd: telemetry.intpSpotUsd,
        holderThresholdTokens,
        baseFeeBps: cfg?.baseFeeBps ?? 20,
        holderFeeBps: cfg?.holderFeeBps ?? 10,
        baseSlotLimit: cfg?.baseAgentLimit ?? 3,
        holderSlotLimit: cfg?.holderAgentLimit ?? 10,
        extraSlotPriceUsd: parseNumericTokenString(cfg?.slotPriceUsdc, 0.2),
        walletBalanceIntp: userBalanceUnits,
      }),
    [
      calcVolumeUsd,
      telemetry.intpSpotUsd,
      holderThresholdTokens,
      cfg?.baseFeeBps,
      cfg?.holderFeeBps,
      cfg?.baseAgentLimit,
      cfg?.holderAgentLimit,
      cfg?.slotPriceUsdc,
      userBalanceUnits,
    ]
  );

  const burnedBarPct = telemetry.burnedSupplyPct > 0 ? Math.max(1.5, telemetry.burnedSupplyPct) : 0;
  const poolBarPct = Math.min(100 - burnedBarPct, Math.max(4, telemetry.poolSupplyPct));
  const holderFloatPct = Math.max(0, 100 - telemetry.burnedSupplyPct - telemetry.poolSupplyPct);
  const holderFloatBarPct = Math.max(0, 100 - burnedBarPct - poolBarPct);

  return (
    <div className="space-y-8">
      <TerminalSectionHeader
        kicker={
          isLiveAsset
            ? `ON-CHAIN ASSET TELEMETRY · SOLANA MAINNET`
            : "PROTOCOL FEE SCHEDULE · SOLANA MAINNET"
        }
        title={
          isLiveAsset
            ? `${BRAND.tokenSymbol} Protocol Utility & Holder ROI`
            : "Settlement Fee Schedule & Slot Capacity ROI"
        }
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-2 border border-[var(--border-subtle)] bg-[#0A0B0F] px-3 py-2 font-mono-tech text-[11px] text-[#C6CBD3]">
              <span
                className={`h-2 w-2 rounded-full ${
                  telemetry.source === "solana-rpc"
                    ? "bg-[#4D8B84] shadow-[0_0_8px_rgba(77,139,132,0.75)]"
                    : "bg-[#B08D57]"
                }`}
              />
              <span>
                {telemetry.source === "solana-rpc" ? "LIVE RPC" : "SOLANA MAINNET"}
                {telemetry.blockNumber
                  ? ` · SLOT #${telemetry.blockNumber.toLocaleString("en-US")}`
                  : ""}
              </span>
            </div>

            <button
              type="button"
              disabled={refreshing || rpcLoading}
              onClick={() => void handleRefreshOnchain()}
              className="term-btn-secondary px-4 py-2"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#C6CBD3] ${
                  refreshing || rpcLoading ? "animate-spin" : ""
                }`}
              />
              <span>Refresh On-Chain</span>
            </button>
          </div>
        }
      />

      {/* 1. Protocol Tier & Asset Card */}
      <div id="protocol-tier-card" className="term-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              {isLiveAsset
                ? `${BRAND.tokenSymbol} SPL MINT ADDRESS · SOLANA MAINNET`
                : "NON-CUSTODIAL SETTLEMENT FEE & TREASURY ROUTING · SOLANA MAINNET"}
            </div>
            <div className="mt-1 font-mono-tech text-sm text-[#F2EEE6] select-all break-all">
              {isLiveAsset
                ? activeAssetCa
                : `Protocol Treasury: ${PUBLIC_ENV.treasuryAddress}`}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isLiveAsset ? (
              <>
                <button
                  type="button"
                  onClick={handleCopyCa}
                  className="term-btn-secondary px-3.5 py-2"
                >
                  {copiedCa ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#4D8B84]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-[#C6CBD3]" />
                      <span>Copy CA</span>
                    </>
                  )}
                </button>

                <a
                  href={BRAND.tokenExplorerUrl || `${SOLANA_EXPLORER_URL}/token/${activeAssetCa}`}
                  target="_blank"
                  rel="noopener"
                  className="term-btn-secondary px-3.5 py-2"
                >
                  <span>Solscan</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#C6CBD3]" />
                </a>

                <a
                  href={`https://jup.ag/swap/SOL-${activeAssetCa}`}
                  target="_blank"
                  rel="noopener"
                  className="term-btn-secondary px-3.5 py-2"
                >
                  <span>Jupiter</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#C6CBD3]" />
                </a>

                {BRAND.tokenBuyUrl ? (
                  <a
                    href={BRAND.tokenBuyUrl}
                    target="_blank"
                    rel="noopener"
                    className="term-btn-primary px-4 py-2"
                  >
                    <span>{BRAND.tokenBuyLabel}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : null}
              </>
            ) : (
              <>
                <a
                  href={`${SOLANA_EXPLORER_URL}/account/${PUBLIC_ENV.treasuryAddress}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="term-btn-secondary px-3.5 py-2"
                >
                  <span>Treasury Solscan</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[#C6CBD3]" />
                </a>
                <Link href="/vote" className="term-btn-secondary px-3.5 py-2 border-[#B08D57]/50!">
                  <span>Governance (/vote)</span>
                </Link>
                <Link href="/app/create" className="term-btn-primary px-4 py-2">
                  <span>Open OTC Desk →</span>
                </Link>
              </>
            )}
          </div>
        </div>

        {authenticated && access ? (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5 border-t border-[var(--border-subtle)] pt-4 font-mono-tech text-xs">
            <div className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5">
              <div className="text-[var(--text-muted)] text-[10px]">VERIFIED WALLET STANDING</div>
              <div className="text-base text-[#F2EEE6] mt-1">
                {isLiveAsset && access.isVerifiedOnchain
                  ? `${formatTokenUnits(access.intpBalanceRaw, 6)} ${BRAND.tokenCode}`
                  : "SIWS Verified"}
              </div>
            </div>
            <div className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5">
              <div className="text-[var(--text-muted)] text-[10px]">ACTIVE ENTITLEMENT TIER</div>
              <div
                className={`text-base mt-1 ${
                  access.tier === "HOLDER" ? "text-[#B08D57]" : "text-[#F2EEE6]"
                }`}
              >
                {access.tier === "HOLDER" ? "PARTNER (10 BPS · 10 SLOTS)" : "STANDARD (20 BPS · 3 SLOTS)"}
              </div>
            </div>
            <div className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5">
              <div className="text-[var(--text-muted)] text-[10px]">FEE SCHEDULE</div>
              <div className="text-sm text-[#C6CBD3] mt-1">
                {roi.isAlreadyEligible
                  ? "50% Fee Cut Unlocked ✓"
                  : isLiveAsset
                    ? `Shortfall: ${formatIntpExactWhole(roi.tokensShortfall)} ${BRAND.tokenCode}`
                    : "20 bps Base · 50 bps Cap"}
              </div>
            </div>
            <div className="border border-[var(--border-subtle)] bg-[#0A0B0F] p-3.5">
              <div className="text-[var(--text-muted)] text-[10px]">SOLANA SLOT</div>
              <div className="text-base text-[#C6CBD3] mt-1">
                {access.blockNumber
                  ? `#${access.blockNumber.toLocaleString("en-US")}`
                  : telemetry.blockNumber
                    ? `#${telemetry.blockNumber.toLocaleString("en-US")}`
                    : "Live RPC"}
              </div>
            </div>
          </div>
        ) : !authenticated ? (
          <div className="border-t border-[var(--border-subtle)] pt-4 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[var(--text-muted)]">
              Connect Phantom, Solflare, or Backpack via SIWS to inspect your live Solana Mainnet fee tier and active agent slot capacity.
            </span>
            <button
              type="button"
              onClick={() => setWalletModalOpen(true)}
              className="term-btn-primary px-4 py-2"
            >
              <span>Connect Wallet →</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* 2. Protocol Economics / Live Supply Cards */}
      {isLiveAsset ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="term-card p-5 border-[#B08D57]/35! bg-[linear-gradient(180deg,rgba(176,141,87,0.07)_0%,rgba(14,17,23,0.92)_100%)] flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#B08D57]">
                  TOTAL SUPPLY
                </span>
                <ShieldCheck className="h-4 w-4 text-[#B08D57]" />
              </div>
              <div>
                <div className="font-mono-tech text-2xl font-semibold text-[#F2EEE6] tracking-tight">
                  {formatIntpCompact(telemetry.totalSupplyIntp)}{" "}
                  <span className="text-xs font-normal text-[#B08D57]">{BRAND.tokenCode}</span>
                </div>
                <div className="mt-1 font-mono-tech text-xs text-[#C6CBD3]">
                  Solana SPL · 6 Decimals
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between font-mono-tech text-[11px]">
                <span className="text-[#4D8B84]">VERIFIED ON-CHAIN</span>
                <span className="text-[var(--text-muted)]">0% LOCKUP</span>
              </div>
            </div>

            <div className="term-card p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  CIRCULATING FLOAT
                </span>
                <Zap className="h-4 w-4 text-[#4D8B84]" />
              </div>
              <div>
                <div className="font-mono-tech text-2xl font-semibold text-[#F2EEE6] tracking-tight">
                  {formatIntpCompact(telemetry.circulatingSupplyIntp)}{" "}
                  <span className="text-xs font-normal text-[#C6CBD3]">{BRAND.tokenCode}</span>
                </div>
                <div className="mt-1 font-mono-tech text-xs text-[#C6CBD3]">
                  {telemetry.circulatingSupplyPct.toFixed(2)}% active · Market Cap{" "}
                  {formatUsd(telemetry.circulatingMarketCapUsd, 0)}
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between font-mono-tech text-[11px]">
                <span className="text-[#4D8B84]">PUBLIC FLOAT</span>
                <span className="text-[var(--text-muted)]">SOLANA MAINNET</span>
              </div>
            </div>

            <div className="term-card p-5 border-[#34D399]/30! flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#6EE7B7]">
                  HOLDER FEE REBATE &amp; GOVERNANCE
                </span>
                <Vote className="h-4 w-4 text-[#4ADE80]" />
              </div>
              <div>
                <div className="font-mono-tech text-2xl font-semibold text-[#F2EEE6] tracking-tight">
                  50%{" "}
                  <span className="text-xs font-normal text-[#6EE7B7]">OTC FEE DISCOUNT</span>
                </div>
                <div className="mt-1 font-mono-tech text-xs text-[#C6CBD3]">
                  20 bps → 10 bps + 10 Active AI Slots
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between font-mono-tech text-[11px]">
                <span className="text-[var(--text-muted)]">
                  Treasury {shortenAddress(PUBLIC_ENV.treasuryAddress, 4)}
                </span>
                <Link
                  href="/rewards"
                  className="inline-flex items-center gap-1 text-[#6EE7B7] hover:text-[#A7F3D0] hover:underline"
                >
                  <span>Rebate Model</span>
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>
            </div>

            <div className="term-card p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  SOLANA DEX TELEMETRY
                </span>
                <Sparkles className="h-4 w-4 text-[#B08D57]" />
              </div>
              <div>
                <div className="font-mono-tech text-2xl font-semibold text-[#F2EEE6] tracking-tight">
                  {formatMicroUsdPrice(telemetry.intpSpotUsd)}
                </div>
                <div className="mt-1 font-mono-tech text-xs text-[#C6CBD3]">
                  24h Vol{" "}
                  <span className="text-[#F2EEE6] font-medium">
                    {formatUsd(telemetry.volume24hUsd, 0)}
                  </span>{" "}
                  · {telemetry.poolWethReserve.toFixed(1)} SOL Depth
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between font-mono-tech text-[11px]">
                <span className="text-[#4D8B84]">INDEXED LIVE</span>
                <a
                  href={`https://dexscreener.com/solana/${activeAssetCa}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#C6CBD3] hover:text-[#F2EEE6] hover:underline"
                >
                  <span>DexScreener</span>
                  <ArrowUpRight className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>

          <div className="term-card p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[11px]">
              <span className="uppercase tracking-wider text-[#C6CBD3]">
                {BRAND.tokenSymbol} ON-CHAIN DISTRIBUTION
              </span>
              <span className="text-[var(--text-muted)]">
                Solana Mainnet Treasury:{" "}
                <a
                  href={`${SOLANA_EXPLORER_URL}/account/${PUBLIC_ENV.treasuryAddress}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#C6CBD3] hover:underline"
                >
                  {shortenAddress(PUBLIC_ENV.treasuryAddress, 6)}
                </a>
              </span>
            </div>

            <div className="h-3 w-full overflow-hidden bg-[#0A0B0F] border border-[var(--border-subtle)] flex">
              {burnedBarPct > 0 && (
                <div
                  style={{ width: `${burnedBarPct}%` }}
                  title={`Burned: ${telemetry.burnedSupplyPct.toFixed(2)}%`}
                  className="h-full bg-[#B08D57] transition-all duration-500"
                />
              )}
              <div
                style={{ width: `${poolBarPct}%` }}
                title={`DEX Liquidity Pool: ${telemetry.poolSupplyPct.toFixed(2)}%`}
                className="h-full bg-[#4D8B84] transition-all duration-500"
              />
              <div
                style={{ width: `${holderFloatBarPct}%` }}
                title={`Public Holder Float: ${holderFloatPct.toFixed(2)}%`}
                className="h-full bg-[#252B37] transition-all duration-500"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono-tech text-[11px]">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 bg-[#4D8B84]" />
                <span className="text-[#C6CBD3]">
                  DEX Liquidity:{" "}
                  <strong className="text-[#F2EEE6]">{telemetry.poolSupplyPct.toFixed(1)}%</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 bg-[#252B37] border border-[#C6CBD3]/30" />
                <span className="text-[#C6CBD3]">
                  Public Float:{" "}
                  <strong className="text-[#F2EEE6]">{holderFloatPct.toFixed(1)}%</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 bg-[#B08D57]" />
                <span className="text-[#C6CBD3]">
                  Burned:{" "}
                  <strong className="text-[#F2EEE6]">{telemetry.burnedSupplyPct.toFixed(2)}%</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 shrink-0 border border-[#4D8B84] bg-transparent" />
                <span className="text-[#4D8B84]">
                  Non-Custodial: <strong>100%</strong>
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="term-card p-5 border-[#B08D57]/35! bg-[linear-gradient(180deg,rgba(176,141,87,0.07)_0%,rgba(14,17,23,0.92)_100%)] flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#B08D57]">
                BASE SETTLEMENT FEE
              </span>
              <ShieldCheck className="h-4 w-4 text-[#B08D57]" />
            </div>
            <div>
              <div className="font-mono-tech text-2xl font-semibold text-[#F2EEE6] tracking-tight">
                20 <span className="text-xs font-normal text-[#B08D57]">BPS (0.20%)</span>
              </div>
              <div className="mt-1 font-mono-tech text-xs text-[#C6CBD3]">
                3 Concurrent Active AI Agent Slots
              </div>
            </div>
            <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between font-mono-tech text-[11px]">
              <span className="text-[#4D8B84]">ZERO CANCEL FEE</span>
              <span className="text-[var(--text-muted)]">50 BPS CAP</span>
            </div>
          </div>

          <div className="term-card p-5 border-[#34D399]/30! flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#6EE7B7]">
                PARTNER TIER FEE
              </span>
              <Zap className="h-4 w-4 text-[#4ADE80]" />
            </div>
            <div>
              <div className="font-mono-tech text-2xl font-semibold text-[#F2EEE6] tracking-tight">
                10 <span className="text-xs font-normal text-[#6EE7B7]">BPS (0.10%)</span>
              </div>
              <div className="mt-1 font-mono-tech text-xs text-[#C6CBD3]">
                10 Concurrent Active AI Agent Slots
              </div>
            </div>
            <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between font-mono-tech text-[11px]">
              <span className="text-[#4D8B84]">50% FEE REDUCTION</span>
              <Link
                href="/rewards"
                className="inline-flex items-center gap-1 text-[#6EE7B7] hover:text-[#A7F3D0] hover:underline"
              >
                <span>Rebate Model</span>
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
          </div>

          <div className="term-card p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                EXTRA AGENT CAPACITY
              </span>
              <Vote className="h-4 w-4 text-[#4D8B84]" />
            </div>
            <div>
              <div className="font-mono-tech text-2xl font-semibold text-[#F2EEE6] tracking-tight">
                0.20 <span className="text-xs font-normal text-[#C6CBD3]">USDC / SLOT</span>
              </div>
              <div className="mt-1 font-mono-tech text-xs text-[#C6CBD3]">
                30-Day Term · Anti-Replay SPL Receipt
              </div>
            </div>
            <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between font-mono-tech text-[11px]">
              <span className="text-[var(--text-muted)]">
                Treasury {shortenAddress(PUBLIC_ENV.treasuryAddress, 4)}
              </span>
              <Link
                href="/vote"
                className="inline-flex items-center gap-1 text-[#C6CBD3] hover:text-[#F2EEE6] hover:underline"
              >
                <span>Governance</span>
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
          </div>

          <div className="term-card p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                SOLANA ORACLE REFERENCE
              </span>
              <Sparkles className="h-4 w-4 text-[#B08D57]" />
            </div>
            <div>
              <div className="font-mono-tech text-2xl font-semibold text-[#F2EEE6] tracking-tight">
                ${telemetry.ethSpotUsd.toFixed(2)}
              </div>
              <div className="mt-1 font-mono-tech text-xs text-[#C6CBD3]">
                Live SOL Spot Reference (USD)
              </div>
            </div>
            <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between font-mono-tech text-[11px]">
              <span className="text-[#4D8B84]">SOLANA MAINNET</span>
              <Link
                href="/rfq"
                className="inline-flex items-center gap-1 text-[#C6CBD3] hover:text-[#F2EEE6] hover:underline"
              >
                <span>OTC RFQ Hub</span>
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* 3. Interactive Fee Savings & Slot Capacity Calculator */}
      <div className="term-card p-6 lg:p-7 border-[#B08D57]/40! bg-[linear-gradient(135deg,rgba(20,24,32,0.96)_0%,rgba(10,11,15,0.98)_100%)] space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 font-mono-tech text-[11px] uppercase tracking-wider text-[#B08D57]">
              <Calculator className="h-3.5 w-3.5" />
              <span>
                {isLiveAsset
                  ? `HOLDER TIER PAYBACK CALCULATOR · >= ${holderThresholdTokens.toLocaleString("en-US")} ${BRAND.tokenCode}`
                  : "PARTNER TIER FEE SAVINGS CALCULATOR · 20 BPS VS 10 BPS"}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-medium text-[#F2EEE6]">
              50% Settlement Fee Discount &amp; Slot Capacity ROI
            </h2>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-2xl">
              {isLiveAsset ? (
                <>
                  Holding{" "}
                  <span className="font-mono-tech text-[#F2EEE6]">
                    {holderThresholdTokens.toLocaleString("en-US")}+ {BRAND.tokenSymbol}
                  </span>{" "}
                  in your self-custody Solana wallet cuts Munara OTC fees in half (
                  <span className="font-mono-tech text-[#C6CBD3]">
                    {roi.baseFeeBps} bps → {roi.holderFeeBps} bps
                  </span>
                  ) and expands active concurrent AI mandates from{" "}
                  <span className="font-mono-tech text-[#C6CBD3]">
                    {cfg?.baseAgentLimit ?? 3} to {cfg?.holderAgentLimit ?? 10}
                  </span>{" "}
                  with zero staking lockup.
                </>
              ) : (
                <>
                  Eligible Partner Tier wallets settle bilateral OTC blocks at{" "}
                  <span className="font-mono-tech text-[#F2EEE6]">10 bps (0.10%)</span> instead of{" "}
                  <span className="font-mono-tech text-[#C6CBD3]">20 bps (0.20%)</span> and unlock{" "}
                  <span className="font-mono-tech text-[#C6CBD3]">
                    {cfg?.holderAgentLimit ?? 10} concurrent active AI agent mandates
                  </span>{" "}
                  with zero custody transfer.
                </>
              )}
            </p>
          </div>

          <div className="border border-[#B08D57]/40 bg-[#0A0B0F] px-4 py-3 font-mono-tech">
            <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              {isLiveAsset
                ? `EST. TIER UNLOCK (${holderThresholdTokens.toLocaleString("en-US")} ${BRAND.tokenCode})`
                : "PARTNER TIER FEE RATE"}
            </div>
            <div className="mt-0.5 text-xl font-semibold text-[#B08D57]">
              {isLiveAsset
                ? roi.tierUnlockCostUsd < 1
                  ? `$${roi.tierUnlockCostUsd.toFixed(2)}`
                  : formatUsd(roi.tierUnlockCostUsd)
                : "0.10% (10 BPS)"}
            </div>
            <div className="text-[10px] text-[#C6CBD3] mt-0.5">
              100% self-custody · Zero price impact execution
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-between space-y-5 border border-[var(--border-subtle)] bg-[#0A0B0F]/85 p-5">
            <div className="space-y-4">
              <div className="flex items-baseline justify-between gap-3">
                <label
                  htmlFor="holder-roi-volume-slider"
                  className="font-mono-tech text-xs uppercase tracking-wider text-[#C6CBD3]"
                >
                  SIMULATED OTC SETTLEMENT VOLUME (USD)
                </label>
                <span className="font-mono-tech text-2xl font-semibold text-[#F2EEE6]">
                  {formatUsd(calcVolumeUsd, 0)}
                </span>
              </div>

              <input
                id="holder-roi-volume-slider"
                type="range"
                min={250}
                max={250_000}
                step={250}
                value={calcVolumeUsd}
                onChange={(e) => setCalcVolumeUsd(Number(e.target.value))}
                className="w-full h-2 accent-[#B08D57] bg-[#1A1F2B] cursor-pointer"
              />

              <div className="flex flex-wrap gap-2 pt-1">
                {VOLUME_PRESETS_USD.map((preset) => {
                  const active = calcVolumeUsd === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCalcVolumeUsd(preset)}
                      className={`px-3 py-1.5 font-mono-tech text-xs border transition-colors ${
                        active
                          ? "border-[#B08D57] bg-[#B08D57]/15 text-[#F2EEE6]"
                          : "border-[var(--border-subtle)] bg-[#11151E] text-[#C6CBD3] hover:border-[#C6CBD3]/40"
                      }`}
                    >
                      {formatUsd(preset, 0)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[var(--border-subtle)] font-mono-tech text-xs">
              <div className="bg-[#11151E] border border-[var(--border-subtle)] p-3">
                <div className="text-[10px] text-[var(--text-muted)]">STANDARD FEE (20 BPS)</div>
                <div className="mt-1 text-base text-[#C6CBD3] line-through decoration-[#C6CBD3]/50">
                  {formatUsd(roi.standardFeeUsd)}
                </div>
              </div>

              <div className="bg-[#11151E] border border-[#4D8B84]/40 p-3">
                <div className="text-[10px] text-[#4D8B84]">PARTNER FEE (10 BPS)</div>
                <div className="mt-1 text-base text-[#F2EEE6] font-semibold">
                  {formatUsd(roi.holderFeeUsd)}
                </div>
              </div>

              <div className="bg-[#11151E] border border-[var(--border-subtle)] p-3">
                <div className="text-[10px] text-[var(--text-muted)]">FEE CEILING</div>
                <div className="mt-1 text-base text-[#F2EEE6]">50 BPS CAP</div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 border border-[#B08D57]/45 bg-[linear-gradient(180deg,rgba(176,141,87,0.12)_0%,rgba(10,11,15,0.95)_100%)] p-5 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between font-mono-tech text-[11px]">
                <span className="uppercase tracking-wider text-[#B08D57]">
                  DIRECT PROTOCOL FEE SAVED
                </span>
                <span className="border border-[#B08D57]/50 bg-[#B08D57]/15 px-2 py-0.5 text-[#F2EEE6]">
                  50% DISCOUNT
                </span>
              </div>

              <div className="font-mono-tech text-3xl sm:text-4xl font-semibold text-[#F2EEE6] tracking-tight">
                +{formatUsd(roi.feeSavedUsd)}
                <span className="ml-2 text-xs font-normal text-[#B08D57]">SAVED</span>
              </div>

              <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)] font-mono-tech text-xs">
                <div className="flex items-center justify-between text-[#C6CBD3]">
                  <span>+{roi.extraSlotsUnlocked} Extra Active Agent Slots (3 → 10)</span>
                  <span className="text-[#F2EEE6]">+{formatUsd(roi.slotCapacityValueUsd)}/30d</span>
                </div>
                <div className="flex items-center justify-between text-[#C6CBD3]">
                  <span>Total Value Unlocked (Fees + Slots)</span>
                  <span className="text-[#4D8B84] font-semibold">
                    +{formatUsd(roi.combinedMonthlyBenefitUsd)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>12-Month Projected Fee Savings</span>
                  <span className="text-[#F2EEE6]">{formatUsd(roi.annualizedFeeSavedUsd)}/yr</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2">
              {isLiveAsset && BRAND.tokenBuyUrl ? (
                <a
                  href={BRAND.tokenBuyUrl}
                  target="_blank"
                  rel="noopener"
                  className="term-btn-primary flex-1 justify-center px-4 py-2.5"
                >
                  <span>{BRAND.tokenBuyLabel}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
              <Link
                href="/app/create"
                className="term-btn-secondary justify-center px-4 py-2.5"
              >
                <span>Deploy Mandate →</span>
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Protocol Entitlement Tiers Reference */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 term-stagger-2">
        <div className="term-card p-6 space-y-4">
          <div className="font-mono-tech text-xs uppercase tracking-wider text-[var(--text-muted)]">
            TIER 01 · STANDARD PRINCIPAL
          </div>
          <h2 className="text-2xl font-medium text-[#F2EEE6]">Standard Access</h2>
          <ul className="space-y-2.5 text-xs text-[#C6CBD3] font-mono-tech">
            <li>• Up to {cfg?.baseAgentLimit ?? 3} concurrent active AI negotiation mandates</li>
            <li>• 0.20% (20 bps) atomic settlement fee on completed OTC fills</li>
            <li>• Zero price impact &amp; zero MEV across SOL, USDC, USDT &amp; Solana SPL tokens</li>
            <li>• Zero fee on cancelled mandates or expired negotiations</li>
          </ul>
        </div>

        <div className="term-card p-6 space-y-4 border-[#B08D57]/40!">
          <div className="font-mono-tech text-xs uppercase tracking-wider text-[#B08D57]">
            {isLiveAsset
              ? `TIER 02 · ELIGIBLE ${BRAND.tokenSymbol} HOLDER (>= ${cfg?.intpHolderThreshold ?? "10,000"} ${BRAND.tokenCode})`
              : "TIER 02 · VERIFIED PARTNER TIER"}
          </div>
          <h2 className="text-2xl font-medium text-[#F2EEE6]">
            {isLiveAsset ? "Holder Protocol Tier" : "Partner Protocol Tier"}
          </h2>
          <ul className="space-y-2.5 text-xs text-[#C6CBD3] font-mono-tech">
            <li>
              • Expanded concurrent active OTC mandates ({cfg?.holderAgentLimit ?? 10} active AI
              agents included)
            </li>
            <li>
              • 50% fee reduction: 0.10% (10 bps) settlement fee on completed OTC fills
            </li>
            <li>
              • Verified directly on-chain on Solana Mainnet RPC with zero custody transfer
            </li>
            <li>
              • Signed Ed25519 governance ballots in{" "}
              <Link href="/vote" className="text-[#B08D57] hover:underline">
                /vote
              </Link>{" "}
              with zero gas cost
            </li>
            <li>• Snapshotted per order so tier changes never alter existing OTC agreements</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
