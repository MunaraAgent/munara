"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, ArrowLeftRight, CheckCircle2, Lock, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { BRAND } from "@/config/brand";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";
import { useTerminalWorkspace } from "@/providers/TerminalProvider";
import { SIMULATION_TOKEN_PRESETS, fetchSolanaMintMetadata, isValidEvmAddress } from "@/lib/tokens";
import {
  calculateSettlementBreakdown,
  formatTokenUnits,
  parseTokenUnits,
} from "@/lib/math";
import {
  DEFAULT_POOL_LIQUIDITY_USD,
  DEFAULT_TOKEN_SPOT_USD,
  checkOffMarketLimit,
  computeAmmSlippageComparison,
  computeSuggestedLimitQuote,
  fetchLiveSpotPricesUsd,
  formatSpotDisplayPrice,
  getDefaultQuantityForAsset,
  getQuickAmountsForAsset,
  type AmmSlippageComparison,
  type LiveSpotSnapshot,
} from "@/lib/spotPricing";
import type { AgentSide, AgentStrategy, PublicAgentView } from "@/lib/types";
import { ConcessionCurvePreview } from "@/components/terminal/TerminalVisuals";
import {
  MandateSideBadge,
  ProtocolLiquidityBadge,
  TerminalAuthGate,
  TerminalSectionHeader,
  isProtocolLiquidityAgentName,
} from "@/components/terminal/TerminalPrimitives";

function formatCompactPoolUsd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "$0";
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

function AmmSavingsBenchmarkCard({
  comparison,
  side,
  quoteSymbol,
  feeBps,
}: {
  comparison: AmmSlippageComparison;
  side: AgentSide;
  quoteSymbol: string;
  feeBps: number;
}) {
  const isUsdQuote =
    quoteSymbol === "USDC" || quoteSymbol === "USDT";
  const barWidthPct = Math.min(100, Math.max(4, comparison.ammTotalLossPct * 6.5));
  const impactSeverityColor =
    comparison.ammTotalLossPct >= 3
      ? "text-[#E28A73]"
      : comparison.ammTotalLossPct >= 0.8
        ? "text-[#B08D57]"
        : "text-[#C6CBD3]";

  return (
    <div className="border border-[var(--border)] bg-[#0A0B0F] p-4 space-y-3 font-mono-tech text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
        <span className="text-[10px] tracking-[0.16em] text-[#F2EEE6]">
          AMM Pool vs Munara OTC
        </span>
        <span className="text-[10px] text-[var(--text-muted)]">
          Pool Depth ~{formatCompactPoolUsd(comparison.poolLiquidityUsd)}
        </span>
      </div>

      {/* AMM Execution Row */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--text-muted)]">
            AMM Pool ({side === "SELL" ? "Est. Out" : "Est. Cost"})
          </span>
          <span className={impactSeverityColor}>
            {comparison.exceedsPoolDepth
              ? "POOL DEPLETED"
              : `-${comparison.ammTotalLossPct.toFixed(2)}% Slippage & Fee`}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="h-1.5 flex-1 bg-[#161A23] overflow-hidden max-w-[160px]">
            <div
              className={`h-full transition-all ${
                comparison.ammTotalLossPct >= 3 ? "bg-[#C96B59]" : "bg-[#B08D57]"
              }`}
              style={{ width: `${barWidthPct}%` }}
            />
          </div>
          <span className="text-[#C6CBD3]">
            ~{comparison.ammEffectiveQuoteHuman} {quoteSymbol}
          </span>
        </div>
      </div>

      {/* Munara Direct OTC Row */}
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)]">
        <span className="text-[#C6CBD3]">Munara Direct OTC</span>
        <span className="text-[#4D8B84]">0.00% Slippage ({feeBps} bps fee)</span>
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] -mt-1.5">
        <span className="text-[var(--text-muted)]">
          {side === "SELL" ? "Mid-Market Net" : "Mid-Market Spend"}
        </span>
        <span className="text-[#F2EEE6] font-medium">
          ~{comparison.munaraEffectiveQuoteHuman} {quoteSymbol}
        </span>
      </div>

      {/* Net Savings Callout */}
      <div className="border border-[#B08D57]/55 bg-[#15130E] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] uppercase tracking-wider text-[#E8D6B5]">
          Est. OTC Savings
        </span>
        <span className="text-sm font-medium text-[#B08D57]">
          +{comparison.netSavedQuoteHuman} {quoteSymbol}
          {!isUsdQuote && comparison.netSavedUsd >= 0.01
            ? ` (~$${comparison.netSavedUsd.toFixed(2)})`
            : ""}
        </span>
      </div>
    </div>
  );
}

function CreateAgentFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { authenticated, setWalletModalOpen } = useMunaraAuth();
  const { isLite, setUiMode, workspace, refreshWorkspace, pushToast } = useTerminalWorkspace();

  const initialSide = searchParams.get("side") === "BUY" ? "BUY" : "SELL";
  const initialQty = searchParams.get("qty") || "5";
  const explicitLimitParam = searchParams.get("limit");
  const forceAutoLimit = searchParams.get("autoLimit") === "1" || !explicitLimitParam;

  const paramBaseAddr = searchParams.get("baseAddr");
  const paramBaseSym = searchParams.get("baseSym");
  const paramBaseDec = searchParams.get("baseDec");
  const paramQuoteAddr = searchParams.get("quoteAddr");
  const paramQuoteSym = searchParams.get("quoteSym");
  const paramQuoteDec = searchParams.get("quoteDec");
  const paramCounterparty = searchParams.get("counterparty")?.trim() || "";
  const isFromRfqTicket = searchParams.get("rfq") === "1";

  const resolvedBasePreset = paramBaseAddr
    ? SIMULATION_TOKEN_PRESETS.findIndex(
        (t) => t.address === paramBaseAddr.trim()
      )
    : 0;
  const resolvedQuotePreset = paramQuoteAddr
    ? SIMULATION_TOKEN_PRESETS.findIndex(
        (t) => t.address === paramQuoteAddr.trim()
      )
    : 1;

  const startBaseSym = paramBaseSym || SIMULATION_TOKEN_PRESETS[0].symbol;
  const startQuoteSym = paramQuoteSym || SIMULATION_TOKEN_PRESETS[1].symbol;
  const startQuoteDec = paramQuoteDec
    ? Number(paramQuoteDec)
    : SIMULATION_TOKEN_PRESETS[1].decimals;

  const initialComputedLimit =
    computeSuggestedLimitQuote({
      side: initialSide,
      quantityHuman: initialQty,
      baseSymbol: startBaseSym,
      quoteSymbol: startQuoteSym,
      quoteDecimals: startQuoteDec,
    })?.limitQuoteHuman ?? (initialSide === "SELL" ? "16.84" : "17.36");

  const initialLimit = forceAutoLimit
    ? initialComputedLimit
    : explicitLimitParam || initialComputedLimit;

  const [name, setName] = useState(
    initialSide === "SELL" ? "Alpha Seller Mandate" : "Sigma Buyer Mandate"
  );
  const [nameTouched, setNameTouched] = useState(false);
  const [side, setSide] = useState<AgentSide>(initialSide);
  const [basePresetIdx, setBasePresetIdx] = useState(
    resolvedBasePreset >= 0 ? resolvedBasePreset : 0
  );
  const [quotePresetIdx, setQuotePresetIdx] = useState(
    resolvedQuotePreset >= 0 ? resolvedQuotePreset : 1
  );
  const [customMode, setCustomMode] = useState(
    Boolean(
      (paramBaseAddr && resolvedBasePreset < 0) ||
        (paramQuoteAddr && resolvedQuotePreset < 0)
    )
  );
  const [baseAddress, setBaseAddress] = useState(
    paramBaseAddr || SIMULATION_TOKEN_PRESETS[0].address
  );
  const [baseSymbol, setBaseSymbol] = useState(
    paramBaseSym || SIMULATION_TOKEN_PRESETS[0].symbol
  );
  const [baseDecimals, setBaseDecimals] = useState(
    paramBaseDec ? Number(paramBaseDec) : SIMULATION_TOKEN_PRESETS[0].decimals
  );
  const [quoteAddress, setQuoteAddress] = useState(
    paramQuoteAddr || SIMULATION_TOKEN_PRESETS[1].address
  );
  const [quoteSymbol, setQuoteSymbol] = useState(
    paramQuoteSym || SIMULATION_TOKEN_PRESETS[1].symbol
  );
  const [quoteDecimals, setQuoteDecimals] = useState(
    paramQuoteDec ? Number(paramQuoteDec) : SIMULATION_TOKEN_PRESETS[1].decimals
  );

  const [quantityHuman, setQuantityHuman] = useState(initialQty);
  const [qtyManuallyTyped, setQtyManuallyTyped] = useState(Boolean(searchParams.get("qty")));
  const [limitQuoteHuman, setLimitQuoteHuman] = useState(initialLimit);
  const [limitAuto, setLimitAuto] = useState(forceAutoLimit);
  const [limitManuallyTyped, setLimitManuallyTyped] = useState(false);
  const [spotPrices, setSpotPrices] =
    useState<Record<string, number>>(DEFAULT_TOKEN_SPOT_USD);
  const [spotByAddress, setSpotByAddress] = useState<Record<string, number>>({});
  const [poolLiquidity, setPoolLiquidity] =
    useState<Record<string, number>>(DEFAULT_POOL_LIQUIDITY_USD);
  const [poolLiquidityByAddr, setPoolLiquidityByAddr] = useState<Record<string, number>>({});
  const [spotSource, setSpotSource] = useState<LiveSpotSnapshot["source"]>("fallback");
  const [selectedOfferId, setSelectedOfferId] = useState<string | null>(null);
  const [strategy, setStrategy] = useState<AgentStrategy>("balanced");
  const [maxRounds, setMaxRounds] = useState(5);
  const [expiryHours, setExpiryHours] = useState(72);
  const [designatedCounterparty, setDesignatedCounterparty] = useState(paramCounterparty);
  const [publicVisibility, setPublicVisibility] = useState(true);
  const [activateNow, setActivateNow] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [openNetworkAgents, setOpenNetworkAgents] = useState<PublicAgentView[]>([]);

  useEffect(() => {
    fetch("/api/network", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        const list = (d.agents ?? []) as PublicAgentView[];
        setOpenNetworkAgents(
          list.filter((a) => a.status === "Active" || a.status === "Matching")
        );
      })
      .catch(() => {});

    fetchLiveSpotPricesUsd()
      .then((snap) => {
        setSpotPrices(snap.pricesUsd);
        if (snap.pricesByAddress) setSpotByAddress(snap.pricesByAddress);
        if (snap.poolLiquidityUsd) setPoolLiquidity(snap.poolLiquidityUsd);
        if (snap.poolLiquidityByAddress) setPoolLiquidityByAddr(snap.poolLiquidityByAddress);
        setSpotSource(snap.source);
      })
      .catch(() => {});
  }, []);

  // Automatically fetch live Solana Mainnet pool price & SPL decimals if Pro user pastes a custom mint
  useEffect(() => {
    if (!customMode) return;
    const customList = [baseAddress, quoteAddress].filter((a) => isValidEvmAddress(a));
    if (customList.length === 0) return;
    let active = true;
    if (isValidEvmAddress(baseAddress)) {
      fetchSolanaMintMetadata(baseAddress)
        .then((meta) => {
          if (active && meta) setBaseDecimals(meta.decimals);
        })
        .catch(() => {});
    }
    if (isValidEvmAddress(quoteAddress)) {
      fetchSolanaMintMetadata(quoteAddress)
        .then((meta) => {
          if (active && meta) setQuoteDecimals(meta.decimals);
        })
        .catch(() => {});
    }
    fetchLiveSpotPricesUsd(customList)
      .then((snap) => {
        if (!active) return;
        setSpotPrices((prev) => ({ ...prev, ...snap.pricesUsd }));
        if (snap.pricesByAddress) {
          setSpotByAddress((prev) => ({ ...prev, ...snap.pricesByAddress }));
        }
        if (snap.poolLiquidityUsd) {
          setPoolLiquidity((prev) => ({ ...prev, ...snap.poolLiquidityUsd }));
        }
        if (snap.poolLiquidityByAddress) {
          setPoolLiquidityByAddr((prev) => ({ ...prev, ...snap.poolLiquidityByAddress }));
        }
        setSpotSource(snap.source);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [customMode, baseAddress, quoteAddress]);

  const liveSuggestion = useMemo(
    () =>
      computeSuggestedLimitQuote({
        side,
        quantityHuman,
        baseSymbol,
        quoteSymbol,
        quoteDecimals: Number(quoteDecimals),
        baseAddress,
        quoteAddress,
        pricesUsd: spotPrices,
        pricesByAddress: spotByAddress,
      }),
    [side, quantityHuman, baseSymbol, quoteSymbol, quoteDecimals, baseAddress, quoteAddress, spotPrices, spotByAddress]
  );

  useEffect(() => {
    if (!limitAuto) return;
    if (liveSuggestion) {
      setLimitQuoteHuman(liveSuggestion.limitQuoteHuman);
    }
  }, [limitAuto, liveSuggestion]);

  const offMarketHint = useMemo(
    () =>
      checkOffMarketLimit({
        side,
        quantityHuman,
        limitQuoteHuman,
        baseSymbol,
        quoteSymbol,
        quoteDecimals: Number(quoteDecimals),
        baseAddress,
        quoteAddress,
        pricesUsd: spotPrices,
        pricesByAddress: spotByAddress,
      }),
    [side, quantityHuman, limitQuoteHuman, baseSymbol, quoteSymbol, quoteDecimals, baseAddress, quoteAddress, spotPrices, spotByAddress]
  );

  const ownAgentIds = useMemo(
    () => new Set((workspace?.agents ?? []).map((a) => a.id)),
    [workspace?.agents]
  );

  const counterpartyOffers = useMemo(
    () =>
      openNetworkAgents
        .filter((a) => !ownAgentIds.has(a.id))
        .sort((a, b) => {
          const aDesk = isProtocolLiquidityAgentName(a.name) ? 1 : 0;
          const bDesk = isProtocolLiquidityAgentName(b.name) ? 1 : 0;
          return bDesk - aDesk;
        }),
    [openNetworkAgents, ownAgentIds]
  );

  const feeBps = workspace?.quota.feeBps ?? 20;

  const ammComparison = useMemo(
    () =>
      computeAmmSlippageComparison({
        side,
        quantityHuman,
        baseSymbol,
        quoteSymbol,
        quoteDecimals: Number(quoteDecimals),
        feeBps,
        baseAddress,
        quoteAddress,
        pricesUsd: spotPrices,
        pricesByAddress: spotByAddress,
        poolLiquidityUsd: poolLiquidity,
        poolLiquidityByAddress: poolLiquidityByAddr,
      }),
    [
      side,
      quantityHuman,
      baseSymbol,
      quoteSymbol,
      quoteDecimals,
      feeBps,
      baseAddress,
      quoteAddress,
      spotPrices,
      spotByAddress,
      poolLiquidity,
      poolLiquidityByAddr,
    ]
  );

  const feePreview = useMemo(() => {
    try {
      const rawLimit = parseTokenUnits(limitQuoteHuman || "0", quoteDecimals);
      if (rawLimit <= 0n) return null;
      if (side === "SELL") {
        const bd = calculateSettlementBreakdown(rawLimit, feeBps);
        return {
          mode: "SELL" as const,
          minGrossRequired: bd.grossQuote,
          feeOnMinGross: bd.protocolFee,
          netGuaranteed: bd.sellerNet,
        };
      }
      const bd = calculateSettlementBreakdown(rawLimit, feeBps);
      return {
        mode: "BUY" as const,
        maxGross: rawLimit,
        feeIncluded: bd.protocolFee,
        counterpartyNet: bd.sellerNet,
      };
    } catch {
      return null;
    }
  }, [limitQuoteHuman, quoteDecimals, side, feeBps]);

  const handleQuantityChange = (val: string, manual = true) => {
    setSelectedOfferId(null);
    setQtyManuallyTyped(manual);
    setQuantityHuman(val);
    if (!limitManuallyTyped) {
      setLimitAuto(true);
    }
  };

  const applyPresetPair = (bIdx: number, qIdx: number, autoScaleQty = false) => {
    const safeQIdx = bIdx === qIdx ? (bIdx === 1 ? 0 : 1) : qIdx;
    setBasePresetIdx(bIdx);
    setQuotePresetIdx(safeQIdx);
    const b = SIMULATION_TOKEN_PRESETS[bIdx];
    const q = SIMULATION_TOKEN_PRESETS[safeQIdx];
    setBaseAddress(b.address);
    setBaseSymbol(b.symbol);
    setBaseDecimals(b.decimals);
    setQuoteAddress(q.address);
    setQuoteSymbol(q.symbol);
    setQuoteDecimals(q.decimals);
    if (autoScaleQty && !qtyManuallyTyped) {
      setQuantityHuman(getDefaultQuantityForAsset(b.symbol));
    }
    if (!limitManuallyTyped) {
      setLimitAuto(true);
    }
  };

  const handleSelectTickerAsset = (symbol: string) => {
    const bIdx = SIMULATION_TOKEN_PRESETS.findIndex((t) => t.symbol === symbol);
    const usdcIdx = SIMULATION_TOKEN_PRESETS.findIndex((t) => t.symbol === "USDC");
    if (bIdx < 0 || usdcIdx < 0) return;
    setSelectedOfferId(null);
    setCustomMode(false);
    setQtyManuallyTyped(false);
    setLimitManuallyTyped(false);
    setLimitAuto(true);
    setQuantityHuman(getDefaultQuantityForAsset(symbol));
    applyPresetPair(bIdx, usdcIdx, false);
  };

  const oracleTickerAssets = useMemo(
    () =>
      SIMULATION_TOKEN_PRESETS.filter(
        (t) => t.symbol !== "USDC" && t.symbol !== "USDT"
      ),
    []
  );

  const handleSwapPairDirection = () => {
    setSelectedOfferId(null);
    if (!customMode) {
      applyPresetPair(quotePresetIdx, basePresetIdx);
    } else {
      const prevAddr = baseAddress;
      const prevSym = baseSymbol;
      const prevDec = baseDecimals;
      setBaseAddress(quoteAddress);
      setBaseSymbol(quoteSymbol);
      setBaseDecimals(quoteDecimals);
      setQuoteAddress(prevAddr);
      setQuoteSymbol(prevSym);
      setQuoteDecimals(prevDec);
      if (!limitManuallyTyped) {
        setLimitAuto(true);
      }
    }
  };

  const handleCounterMatchOffer = (offer: PublicAgentView) => {
    const oppSide: AgentSide = offer.side === "SELL" ? "BUY" : "SELL";
    setSelectedOfferId(offer.id);
    setSide(oppSide);
    if (!nameTouched) {
      setName(
        oppSide === "BUY"
          ? `Counter Bid · ${offer.baseTokenSymbol}`
          : `Counter Ask · ${offer.baseTokenSymbol}`
      );
    }

    const bAddr =
      offer.baseTokenAddress ||
      SIMULATION_TOKEN_PRESETS.find((t) => t.symbol === offer.baseTokenSymbol)?.address ||
      baseAddress;
    const qAddr =
      offer.quoteTokenAddress ||
      SIMULATION_TOKEN_PRESETS.find((t) => t.symbol === offer.quoteTokenSymbol)?.address ||
      quoteAddress;

    const bIdx = SIMULATION_TOKEN_PRESETS.findIndex(
      (t) => t.address === bAddr.trim()
    );
    const qIdx = SIMULATION_TOKEN_PRESETS.findIndex(
      (t) => t.address === qAddr.trim()
    );

    if (bIdx >= 0 && qIdx >= 0) {
      setCustomMode(false);
      applyPresetPair(bIdx, qIdx);
    } else {
      setCustomMode(true);
      setBaseAddress(bAddr);
      setBaseSymbol(offer.baseTokenSymbol);
      setBaseDecimals(offer.baseTokenDecimals);
      setQuoteAddress(qAddr);
      setQuoteSymbol(offer.quoteTokenSymbol);
      setQuoteDecimals(offer.quoteTokenDecimals);
    }

    const exactQty = formatTokenUnits(offer.quantityRaw, offer.baseTokenDecimals);
    setQuantityHuman(exactQty);
    setLimitManuallyTyped(false);
    setLimitAuto(true);

    const matchedLimit = computeSuggestedLimitQuote({
      side: oppSide,
      quantityHuman: exactQty,
      baseSymbol: offer.baseTokenSymbol,
      quoteSymbol: offer.quoteTokenSymbol,
      quoteDecimals: offer.quoteTokenDecimals,
      pricesUsd: spotPrices,
    });
    if (matchedLimit) {
      setLimitQuoteHuman(matchedLimit.limitQuoteHuman);
    }

    pushToast(
      "info",
      matchedLimit
        ? `Matched ${oppSide} ${exactQty} ${offer.baseTokenSymbol} (~${matchedLimit.spotTotalHuman} ${offer.quoteTokenSymbol}). Click Launch to execute!`
        : `Aligned as ${oppSide} ${exactQty} ${offer.baseTokenSymbol} vs ${offer.quoteTokenSymbol}`
    );
  };

  if (!authenticated) {
    return (
      <TerminalAuthGate
        title={isLite ? "New OTC Trade" : "Create Autonomous Agent"}
        description="Authenticate your Solana Mainnet wallet via SIWS before configuring private OTC reservation limits."
        onConnect={() => setWalletModalOpen(true)}
      />
    );
  }

  const quota = workspace?.quota;
  const quotaFull = quota ? quota.availableSlots <= 0 : false;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);

    const effectiveName =
      isLite && !nameTouched
        ? `${side} ${quantityHuman || "1"} ${baseSymbol} Mandate`.slice(0, 80)
        : name;

    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: effectiveName,
          side,
          baseTokenAddress: baseAddress,
          baseTokenSymbol: baseSymbol,
          baseTokenDecimals: Number(baseDecimals),
          quoteTokenAddress: quoteAddress,
          quoteTokenSymbol: quoteSymbol,
          quoteTokenDecimals: Number(quoteDecimals),
          quantityHuman,
          limitQuoteHuman,
          strategy: isLite ? "balanced" : strategy,
          maxRounds: isLite ? 5 : Number(maxRounds),
          expiryHours: isLite ? 72 : Number(expiryHours),
          designatedCounterparty: designatedCounterparty.trim() || undefined,
          publicVisibility: isLite ? true : publicVisibility,
          activateNow: isLite ? true : activateNow,
        }),
      });
      const data = await res.json();
      await refreshWorkspace();

      if (res.status === 409 && data.activationError === "SLOT_QUOTA_EXCEEDED") {
        setErrorMsg(
          "Active agent limit reached. Cancel or pause an unused agent in My Agents first."
        );
        pushToast("error", "Active agent limit reached. Saved as Draft.");
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to create agent");
        return;
      }

      const agreementsReached = Number(data.orchestration?.agreementsReached ?? 0);
      const matchesCreated = Number(data.orchestration?.matchesCreated ?? 0);

      if (agreementsReached > 0) {
        pushToast("success", "Counterparty matched & deal agreed! Ready to sign.");
        router.push("/app/deals");
        return;
      }

      if (matchesCreated > 0) {
        pushToast("success", "Counterparty matched. Negotiation in progress!");
        router.push("/app/negotiations");
        return;
      }

      pushToast(
        "success",
        data.activated ? "Agent launched and scanning for counterparties" : "Draft agent saved"
      );
      router.push("/app/agents");
    } finally {
      setSubmitting(false);
    }
  };

  /* ==========================================================================
     LITE MODE · CLEAN, BALANCED 4-FIELD TRADE TICKET + CLEAR DEAL SUMMARY
     ========================================================================== */
  if (isLite) {
    return (
      <div className="space-y-6">
        <TerminalSectionHeader
          kicker=""
          title="New OTC Trade"
          actions={
            <button
              type="button"
              onClick={() => setUiMode("pro")}
              className="term-btn-secondary px-3.5 py-2 text-xs"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#C6CBD3]" />
              <span>Advanced (Pro)</span>
            </button>
          }
        />

        {/* Direct RFQ Ticket Banner */}
        {isFromRfqTicket && (
          <div className="border border-[#34D399]/45 bg-[#0A1713] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-[#E6F8F0]">
              <span className="h-2 w-2 rounded-full bg-[#34D399] shadow-[0_0_10px_rgba(52,211,153,0.9)]" />
              <span>
                <strong className="font-semibold">Direct OTC Ticket Matched:</strong> Counter-side
                pre-filled ({side} {quantityHuman} {baseSymbol} ↔ {quoteSymbol}) with 0% DEX
                slippage. Click Launch below to match immediately.
              </span>
            </div>
            <Link
              href="/rfq"
              className="font-mono-tech text-[11px] uppercase tracking-wider text-[#6EE7B7] hover:underline"
            >
              View Ticket Hub →
            </Link>
          </div>
        )}

        {/* Live Solana Mainnet Spot Oracle Strip */}
        <div className="border border-[var(--border-subtle)] bg-[#0E1117] px-4 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[10px] uppercase tracking-[0.18em]">
            <span className="inline-flex items-center gap-2 text-[#C6CBD3]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#4D8B84]" aria-hidden="true" />
              <span>LIVE SOLANA MAINNET POOL ORACLE · 0% SLIPPAGE OTC</span>
            </span>
            <span className="text-[var(--text-muted)]">
              {spotSource === "solana-dex" ? "INDEXED LIVE ON SOLANA" : "SPOT REFERENCE"}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {oracleTickerAssets.map((asset) => {
              const usd = spotPrices[asset.symbol];
              const active = !customMode && baseSymbol === asset.symbol;
              return (
                <button
                  key={asset.symbol}
                  type="button"
                  onClick={() => handleSelectTickerAsset(asset.symbol)}
                  className={`px-2.5 py-1.5 border font-mono-tech text-[11px] inline-flex items-center gap-2 transition-colors ${
                    active
                      ? "border-[#B08D57] bg-[#171510] text-[#F2EEE6]"
                      : "border-[var(--border-subtle)] bg-[#0A0B0F] text-[#C6CBD3] hover:border-[#C6CBD3] hover:text-[#F2EEE6]"
                  }`}
                >
                  <span className="font-semibold text-[#F2EEE6]">
                    {asset.symbol === BRAND.tokenCode ? BRAND.tokenSymbol : asset.symbol}
                  </span>
                  {usd ? (
                    <span className="text-[#4D8B84]">${formatSpotDisplayPrice(usd)}</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick 1-Click Match Strip */}
        {counterpartyOffers.length > 0 && (
          <div className="term-card p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F2EEE6]">
                Available Market Offers ({counterpartyOffers.length}) · 1-click match with live spot price
              </span>
              {liveSuggestion && (
                <span className="font-mono-tech text-[10px] text-[#4D8B84]">
                  1 {baseSymbol} ≈ {liveSuggestion.unitRateHuman} {quoteSymbol}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {counterpartyOffers.slice(0, 4).map((offer) => {
                const qtyStr = formatTokenUnits(offer.quantityRaw, offer.baseTokenDecimals);
                const oppSide = offer.side === "SELL" ? "BUY" : "SELL";
                const oppLabel = offer.side === "SELL" ? "Buy" : "Sell";
                const isSelected = selectedOfferId === offer.id;
                const offerEst = computeSuggestedLimitQuote({
                  side: oppSide,
                  quantityHuman: qtyStr,
                  baseSymbol: offer.baseTokenSymbol,
                  baseAddress: offer.baseTokenAddress,
                  quoteSymbol: offer.quoteTokenSymbol,
                  quoteAddress: offer.quoteTokenAddress,
                  quoteDecimals: offer.quoteTokenDecimals,
                  pricesUsd: spotPrices,
                  pricesByAddress: spotByAddress,
                });
                return (
                  <div
                    key={offer.id}
                    className={`border p-3 flex items-center justify-between gap-3 text-xs transition-colors ${
                      isSelected
                        ? "border-[#4D8B84] bg-[#0F1718]"
                        : "border-[var(--border-subtle)] bg-[#0A0B0F]"
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono-tech">
                        <MandateSideBadge side={offer.side} />
                        <span className="text-[#F2EEE6]">
                          {qtyStr} {offer.baseTokenSymbol} ↔ {offer.quoteTokenSymbol}
                        </span>
                        {isProtocolLiquidityAgentName(offer.name) && <ProtocolLiquidityBadge />}
                      </div>
                      {offerEst && (
                        <div className="font-mono-tech text-[10px] text-[#4D8B84]">
                          Est. market ~{offerEst.spotTotalHuman} {offer.quoteTokenSymbol}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCounterMatchOffer(offer)}
                      className={`shrink-0 px-3 py-1.5 text-[11px] ${
                        isSelected ? "term-btn-primary" : "term-btn-secondary"
                      }`}
                    >
                      <span>
                        {isSelected ? "Selected ✓" : `${oppLabel} ${qtyStr} ${offer.baseTokenSymbol} →`}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {quotaFull && (
          <div className="term-card term-card-pending p-4 flex items-center gap-2.5 text-xs text-[#F2EEE6]">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#B08D57]" />
            <span>
              Active agent limit reached. Cancel an unused agent in{" "}
              <Link href="/app/agents" className="underline">
                My Agents
              </Link>{" "}
              first.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Clean Essential Trade Form */}
          <form onSubmit={handleSubmit} className="lg:col-span-7 term-card p-6 space-y-6">
            {/* 1. Side Toggle */}
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-2">
                What do you want to do?
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {(["SELL", "BUY"] as const).map((s) => {
                  const selected = side === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSide(s)}
                      className={`py-3 px-4 font-mono-tech text-xs uppercase tracking-wider border transition-colors inline-flex items-center justify-center gap-2 ${
                        selected
                          ? "border-[#F2EEE6] bg-[#F2EEE6] text-[#0A0B0F] font-medium"
                          : "border-[var(--border)] bg-[#0A0B0F] text-[#C6CBD3] hover:border-[#C6CBD3] hover:text-[#F2EEE6]"
                      }`}
                    >
                      <span aria-hidden="true">{s === "SELL" ? "↑" : "↓"}</span>
                      <span>{s === "SELL" ? `Sell ${baseSymbol}` : `Buy ${baseSymbol}`}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Token Pair */}
            <div className="border-t border-[var(--border-subtle)] pt-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--text-muted)]">Token Pair</span>
                <button
                  type="button"
                  onClick={handleSwapPairDirection}
                  className="inline-flex items-center gap-1.5 font-mono-tech text-xs text-[#C6CBD3] hover:text-[#F2EEE6] transition-colors"
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  <span>Flip Pair</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                    {side === "SELL" ? "You Sell" : "You Buy"}
                  </label>
                  <select
                    value={basePresetIdx}
                    onChange={(e) => {
                      setCustomMode(false);
                      applyPresetPair(Number(e.target.value), quotePresetIdx, true);
                    }}
                    className="term-input px-3 py-2.5 font-mono-tech text-xs"
                  >
                    {SIMULATION_TOKEN_PRESETS.map((t, idx) => (
                      <option key={t.address} value={idx}>
                        {t.symbol} · {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                    {side === "SELL" ? "You Receive" : "You Pay With"}
                  </label>
                  <select
                    value={quotePresetIdx}
                    onChange={(e) => {
                      setCustomMode(false);
                      applyPresetPair(basePresetIdx, Number(e.target.value));
                    }}
                    className="term-input px-3 py-2.5 font-mono-tech text-xs"
                  >
                    {SIMULATION_TOKEN_PRESETS.map((t, idx) => (
                      <option key={t.address} value={idx}>
                        {t.symbol} · {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* 3. Amount & Protected Price */}
            <div className="border-t border-[var(--border-subtle)] pt-5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                    <label className="block text-xs text-[var(--text-muted)]">
                      Amount ({baseSymbol})
                    </label>
                    <div className="flex items-center gap-1 font-mono-tech text-[10px]">
                      {getQuickAmountsForAsset(baseSymbol).map((presetQty) => (
                        <button
                          key={presetQty}
                          type="button"
                          onClick={() => handleQuantityChange(presetQty, true)}
                          className={`px-1.5 py-0.5 border transition-colors ${
                            quantityHuman === presetQty
                              ? "border-[#F2EEE6] text-[#F2EEE6]"
                              : "border-[var(--border)] text-[var(--text-muted)] hover:text-[#F2EEE6]"
                          }`}
                        >
                          {Number(presetQty) >= 1000000
                            ? `${Number(presetQty) / 1000000}M`
                            : Number(presetQty) >= 1000
                              ? `${Number(presetQty) / 1000}K`
                              : presetQty}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="text"
                    required
                    value={quantityHuman}
                    onChange={(e) => handleQuantityChange(e.target.value)}
                    className="term-input px-3.5 py-2.5 font-mono-tech text-base"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5 gap-2">
                    <label className="text-xs text-[var(--text-muted)]">
                      {side === "SELL"
                        ? `Min Total Price (${quoteSymbol})`
                        : `Max Total Spend (${quoteSymbol})`}
                    </label>
                    {liveSuggestion ? (
                      <button
                        type="button"
                        onClick={() => {
                          setLimitManuallyTyped(false);
                          setLimitAuto(true);
                          setLimitQuoteHuman(liveSuggestion.limitQuoteHuman);
                        }}
                        className={`font-mono-tech text-[10px] uppercase tracking-wider transition-colors ${
                          limitAuto
                            ? "text-[#4D8B84]"
                            : "text-[#B08D57] hover:text-[#F2EEE6] underline underline-offset-2"
                        }`}
                      >
                        {limitAuto ? "Auto Spot · Private" : "Reset to Spot"}
                      </button>
                    ) : (
                      <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[#4D8B84]">
                        Private
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    value={limitQuoteHuman}
                    onChange={(e) => {
                      setLimitManuallyTyped(true);
                      setLimitAuto(false);
                      setLimitQuoteHuman(e.target.value);
                    }}
                    className="term-input px-3.5 py-2.5 font-mono-tech text-base"
                  />
                </div>
              </div>

              {liveSuggestion && (
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[11px] text-[var(--text-muted)]">
                  <span>
                    Live reference: 1 {baseSymbol} ≈ {liveSuggestion.unitRateHuman} {quoteSymbol}
                  </span>
                  <span>
                    Mid-market value: ~{liveSuggestion.spotTotalHuman} {quoteSymbol}
                  </span>
                </div>
              )}

              {offMarketHint && (
                <div className="border border-[#B08D57]/55 bg-[#17140E] p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs text-[#E6D5B8]">
                  <span>{offMarketHint.message}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setLimitManuallyTyped(false);
                      setLimitAuto(true);
                      setLimitQuoteHuman(offMarketHint.suggestedLimitHuman);
                    }}
                    className="border border-[#B08D57] bg-[#0A0B0F] px-2.5 py-1 font-mono-tech text-[10px] uppercase tracking-wider text-[#F2EEE6] hover:bg-[#B08D57] hover:text-[#0A0B0F] transition-colors shrink-0"
                  >
                    Use Market Price ({offMarketHint.suggestedLimitHuman} {quoteSymbol})
                  </button>
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="border border-[var(--error)]/70 bg-[#171113] p-3.5 text-xs text-[#E6C5C5]">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="term-btn-primary w-full py-3.5 text-xs"
            >
              {submitting ? "LAUNCHING AGENT…" : `Launch ${side === "SELL" ? "Sell" : "Buy"} Agent →`}
            </button>
          </form>

          {/* Right: Clean, Visual Trade Summary Card (Not Empty, Zero Jargon) */}
          <div className="lg:col-span-5 term-card p-6 space-y-5">
            <div className="border-b border-[var(--border-subtle)] pb-3 flex items-center justify-between">
              <h2 className="text-base font-medium text-[#F2EEE6]">Trade Summary</h2>
              <span className="font-mono-tech text-[11px] text-[#C6CBD3]">
                {(feeBps / 100).toFixed(2)}% fee on fill
              </span>
            </div>

            <div className="space-y-3 font-mono-tech text-xs">
              <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)]">
                  {side === "SELL" ? "You Deliver" : "You Receive"}
                </span>
                <span className="text-sm text-[#F2EEE6]">
                  {quantityHuman || "0"} {baseSymbol}
                </span>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)]">
                  {side === "SELL" ? "Minimum Gross Price" : "Maximum Total Spend"}
                </span>
                <span className="text-sm text-[#F2EEE6]">
                  {limitQuoteHuman || "0"} {quoteSymbol}
                </span>
              </div>

              {feePreview && (
                <div className="flex items-center justify-between py-2.5 bg-[#0A0B0F] px-3.5 border border-[var(--border)]">
                  <span className="text-[#C6CBD3]">
                    {feePreview.mode === "SELL" ? "Guaranteed Net to You" : "Included Protocol Fee"}
                  </span>
                  <span className="text-sm font-medium text-[#F2EEE6]">
                    {feePreview.mode === "SELL"
                      ? `${formatTokenUnits(feePreview.netGuaranteed, quoteDecimals)} ${quoteSymbol}`
                      : `${formatTokenUnits(feePreview.feeIncluded, quoteDecimals)} ${quoteSymbol}`}
                  </span>
                </div>
              )}
            </div>

            {ammComparison && (
              <AmmSavingsBenchmarkCard
                comparison={ammComparison}
                side={side}
                quoteSymbol={quoteSymbol}
                feeBps={feeBps}
              />
            )}

            <div className="space-y-2.5 pt-1 text-xs text-[#C6CBD3]">
              <div className="flex items-start gap-2.5">
                <Lock className="h-3.5 w-3.5 text-[#4D8B84] shrink-0 mt-0.5" />
                <span>Your limit price is private. Counterparties never see it.</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#4D8B84] shrink-0 mt-0.5" />
                <span>AI negotiates for a better price, never worse than your limit.</span>
              </div>
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[#4D8B84] shrink-0 mt-0.5" />
                <span>Funds stay in your wallet until you sign the final swap.</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==========================================================================
     PRO MODE · FULL INSTITUTIONAL MANDATE BUILDER & CONCESSION TELEMETRY
     ========================================================================== */
  return (
    <div className="space-y-6">
      {isFromRfqTicket && (
        <div className="border border-[#34D399]/45 bg-[#0A1713] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#E6F8F0]">
            <span className="h-2 w-2 rounded-full bg-[#34D399] shadow-[0_0_10px_rgba(52,211,153,0.9)]" />
            <span>
              <strong className="font-semibold">Direct RFQ Counter-Mandate Pre-Filled:</strong>{" "}
              {side} {quantityHuman} {baseSymbol} vs {quoteSymbol}. Review your reservation limit
              and deploy to initiate instant matching.
            </span>
          </div>
          <Link
            href="/rfq"
            className="font-mono-tech text-[11px] uppercase tracking-wider text-[#6EE7B7] hover:underline"
          >
            RFQ Hub →
          </Link>
        </div>
      )}

      <TerminalSectionHeader
        kicker="MANDATE BUILDER · LAUNCH SCAN + HOURLY AUTO-DISCOVERY"
        title="Create OTC Agent"
        actions={
          quota && (
            <div className="border border-[var(--border)] bg-[#11141A] px-3.5 py-2 font-mono-tech text-xs text-[#C6CBD3]">
              Applicable Fee: <span className="text-[#F2EEE6]">{quota.feeBps} bps</span>
            </div>
          )
        }
      />

      {/* Pro Live Solana Mainnet Spot Oracle Strip */}
      <div className="border border-[var(--border-subtle)] bg-[#0E1117] px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[10px] uppercase tracking-[0.18em]">
          <span className="inline-flex items-center gap-2 text-[#C6CBD3]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#4D8B84]" aria-hidden="true" />
            <span>SOLANA MAINNET ON-CHAIN POOL ORACLE · CLICK TO CONFIGURE PAIR</span>
          </span>
          <span className="text-[var(--text-muted)]">
            {spotSource === "solana-dex" ? "LIVE POOL FEED (SOLANA)" : "SPOT REFERENCE"}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {oracleTickerAssets.map((asset) => {
            const usd = spotPrices[asset.symbol];
            const active = !customMode && baseSymbol === asset.symbol;
            return (
              <button
                key={asset.symbol}
                type="button"
                onClick={() => handleSelectTickerAsset(asset.symbol)}
                className={`px-2.5 py-1.5 border font-mono-tech text-[11px] inline-flex items-center gap-2 transition-colors ${
                  active
                    ? "border-[#B08D57] bg-[#171510] text-[#F2EEE6]"
                    : "border-[var(--border-subtle)] bg-[#0A0B0F] text-[#C6CBD3] hover:border-[#C6CBD3] hover:text-[#F2EEE6]"
                }`}
              >
                <span className="font-semibold text-[#F2EEE6]">
                  {asset.symbol === BRAND.tokenCode ? BRAND.tokenSymbol : asset.symbol}
                </span>
                {usd ? (
                  <span className="text-[#4D8B84]">${formatSpotDisplayPrice(usd)}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Counterparty Offers for 1-Click Matching */}
      {counterpartyOffers.length > 0 && (
        <div className="term-card p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 font-mono-tech text-[11px] uppercase tracking-[0.18em] text-[#F2EEE6]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#4D8B84]" aria-hidden="true" />
              <span>
                Open Counterparty Offers ({counterpartyOffers.length}) · Select to Align Pair &amp;
                Quantity
              </span>
            </div>
            <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
              Auto-fills opposite side &amp; exact token pair
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {counterpartyOffers.slice(0, 4).map((offer) => {
              const qtyStr = formatTokenUnits(offer.quantityRaw, offer.baseTokenDecimals);
              const oppSide = offer.side === "SELL" ? "BUY" : "SELL";
              const oppLabel = oppSide;
              const isSelected = selectedOfferId === offer.id;
              const offerEst = computeSuggestedLimitQuote({
                side: oppSide,
                quantityHuman: qtyStr,
                baseSymbol: offer.baseTokenSymbol,
                baseAddress: offer.baseTokenAddress,
                quoteSymbol: offer.quoteTokenSymbol,
                quoteAddress: offer.quoteTokenAddress,
                quoteDecimals: offer.quoteTokenDecimals,
                pricesUsd: spotPrices,
                pricesByAddress: spotByAddress,
              });
              return (
                <div
                  key={offer.id}
                  className={`border p-3 flex items-center justify-between gap-3 text-xs transition-colors ${
                    isSelected
                      ? "border-[#4D8B84] bg-[#0F1718]"
                      : "border-[var(--border-subtle)] bg-[#0A0B0F]"
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-mono-tech">
                      <MandateSideBadge side={offer.side} />
                      <span className="text-[#F2EEE6]">
                        {qtyStr} {offer.baseTokenSymbol} ↔ {offer.quoteTokenSymbol}
                      </span>
                      {isProtocolLiquidityAgentName(offer.name) && <ProtocolLiquidityBadge />}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {offer.name}
                      {offerEst ? ` · Est. ~${offerEst.spotTotalHuman} ${offer.quoteTokenSymbol}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCounterMatchOffer(offer)}
                    className={`shrink-0 px-3 py-1.5 text-[10px] ${
                      isSelected ? "term-btn-primary" : "term-btn-secondary"
                    }`}
                  >
                    <span>
                      {isSelected ? "Selected ✓" : `${oppLabel} ${qtyStr} ${offer.baseTokenSymbol} →`}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {quotaFull && activateNow && (
        <div className="term-card term-card-pending p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#F2EEE6]">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#B08D57]" />
            <span>
              Concurrent active agent capacity reached. Save as Draft or cancel/pause an unused
              mandate in{" "}
              <Link href="/app/agents" className="underline text-[#F2EEE6]">
                My Agents
              </Link>
              .
            </span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSubmit} className="xl:col-span-7 space-y-6">
          <div className="term-card p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Agent Mandate Side
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(["SELL", "BUY"] as const).map((s) => {
                    const selected = side === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setSide(s);
                          if (!nameTouched) {
                            setName(
                              s === "SELL" ? "Alpha Seller Mandate" : "Sigma Buyer Mandate"
                            );
                          }
                        }}
                        className={`py-2.5 px-3 font-mono-tech text-xs uppercase tracking-wider border transition-colors inline-flex items-center justify-center gap-1.5 ${
                          selected
                            ? "border-[#F2EEE6] bg-[#F2EEE6] text-[#0A0B0F] font-medium"
                            : "border-[var(--border)] bg-[#0A0B0F] text-[#C6CBD3] hover:border-[#C6CBD3] hover:text-[#F2EEE6]"
                        }`}
                      >
                        <span aria-hidden="true">{s === "SELL" ? "↑" : "↓"}</span>
                        <span>{s === "SELL" ? `SELL ${baseSymbol}` : `BUY ${baseSymbol}`}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Agent Name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => {
                    setNameTouched(true);
                    setName(e.target.value);
                  }}
                  className="term-input px-3 py-2 text-sm"
                />
              </div>
            </div>

            {/* Asset Pair Configuration */}
            <div className="border-t border-[var(--border-subtle)] pt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-tech text-[11px] uppercase tracking-wider text-[#C6CBD3]">
                  Settlement Market Pair ({baseSymbol} / {quoteSymbol})
                </span>
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={handleSwapPairDirection}
                    className="inline-flex items-center gap-1.5 font-mono-tech text-[11px] text-[#C6CBD3] hover:text-[#F2EEE6] transition-colors"
                  >
                    <ArrowLeftRight className="h-3 w-3" />
                    <span>Swap Pair</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomMode((v) => !v)}
                    className="font-mono-tech text-[11px] text-[#F2EEE6] underline-offset-4 hover:underline"
                  >
                    {customMode ? "Select Solana SPL Presets" : "Custom SPL Mint"}
                  </button>
                </div>
              </div>

              {!customMode ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      {side === "SELL"
                        ? "Base Asset (Asset You Deliver)"
                        : "Base Asset (Asset You Buy)"}
                    </label>
                    <select
                      value={basePresetIdx}
                      onChange={(e) => applyPresetPair(Number(e.target.value), quotePresetIdx, true)}
                      className="term-input px-3 py-2 font-mono-tech text-xs"
                    >
                      {SIMULATION_TOKEN_PRESETS.map((t, idx) => (
                        <option key={t.address} value={idx}>
                          {t.symbol} · {t.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-mono-tech text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">
                      {side === "SELL"
                        ? "Quote Asset (Asset You Receive)"
                        : "Quote Asset (Asset You Pay With)"}
                    </label>
                    <select
                      value={quotePresetIdx}
                      onChange={(e) => applyPresetPair(basePresetIdx, Number(e.target.value))}
                      className="term-input px-3 py-2 font-mono-tech text-xs"
                    >
                      {SIMULATION_TOKEN_PRESETS.map((t, idx) => (
                        <option key={t.address} value={idx}>
                          {t.symbol} · {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2 border border-[var(--border)] bg-[#0A0B0F] p-3">
                    <div className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                      BASE ASSET ({side === "SELL" ? "YOU DELIVER" : "YOU BUY"})
                    </div>
                    <input
                      type="text"
                      placeholder="Base58 SPL Mint..."
                      value={baseAddress}
                      onChange={(e) => setBaseAddress(e.target.value.trim())}
                      className="term-input px-2.5 py-1.5 font-mono-tech text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Symbol"
                        value={baseSymbol}
                        onChange={(e) => setBaseSymbol(e.target.value)}
                        className="term-input px-2.5 py-1.5 font-mono-tech text-xs"
                      />
                      <input
                        type="number"
                        min={0}
                        max={36}
                        value={baseDecimals}
                        onChange={(e) => setBaseDecimals(Number(e.target.value))}
                        className="term-input px-2.5 py-1.5 font-mono-tech text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-2 border border-[var(--border)] bg-[#0A0B0F] p-3">
                    <div className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                      QUOTE ASSET ({side === "SELL" ? "YOU RECEIVE" : "YOU PAY"})
                    </div>
                    <input
                      type="text"
                      placeholder="Base58 SPL Mint..."
                      value={quoteAddress}
                      onChange={(e) => setQuoteAddress(e.target.value.trim())}
                      className="term-input px-2.5 py-1.5 font-mono-tech text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Symbol"
                        value={quoteSymbol}
                        onChange={(e) => setQuoteSymbol(e.target.value)}
                        className="term-input px-2.5 py-1.5 font-mono-tech text-xs"
                      />
                      <input
                        type="number"
                        min={0}
                        max={36}
                        value={quoteDecimals}
                        onChange={(e) => setQuoteDecimals(Number(e.target.value))}
                        className="term-input px-2.5 py-1.5 font-mono-tech text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Quantities & Hard Financial Constraints */}
            <div className="border-t border-[var(--border-subtle)] pt-5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
                    <label className="block font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      {side === "SELL"
                        ? `Exact Amount to Sell (${baseSymbol})`
                        : `Exact Amount to Buy (${baseSymbol})`}
                    </label>
                    <div className="flex items-center gap-1 font-mono-tech text-[10px]">
                      {getQuickAmountsForAsset(baseSymbol).map((presetQty) => (
                        <button
                          key={presetQty}
                          type="button"
                          onClick={() => handleQuantityChange(presetQty, true)}
                          className={`px-1.5 py-0.5 border transition-colors ${
                            quantityHuman === presetQty
                              ? "border-[#F2EEE6] text-[#F2EEE6]"
                              : "border-[var(--border)] text-[var(--text-muted)] hover:text-[#F2EEE6]"
                          }`}
                        >
                          {Number(presetQty) >= 1000000
                            ? `${Number(presetQty) / 1000000}M`
                            : Number(presetQty) >= 1000
                              ? `${Number(presetQty) / 1000}K`
                              : presetQty}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="text"
                    required
                    value={quantityHuman}
                    onChange={(e) => handleQuantityChange(e.target.value)}
                    className="term-input px-3 py-2 font-mono-tech text-sm"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5 gap-2">
                    <label className="block font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      {side === "SELL"
                        ? `Minimum Sell Price (${quoteSymbol})`
                        : `Maximum Buy Price (${quoteSymbol})`}
                    </label>
                    {liveSuggestion && (
                      <button
                        type="button"
                        onClick={() => {
                          setLimitManuallyTyped(false);
                          setLimitAuto(true);
                          setLimitQuoteHuman(liveSuggestion.limitQuoteHuman);
                        }}
                        className={`font-mono-tech text-[10px] uppercase tracking-wider ${
                          limitAuto
                            ? "text-[#4D8B84]"
                            : "text-[#B08D57] hover:text-[#F2EEE6] underline underline-offset-2"
                        }`}
                      >
                        {limitAuto ? "AUTO SPOT" : "RESET TO SPOT"}
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    value={limitQuoteHuman}
                    onChange={(e) => {
                      setLimitManuallyTyped(true);
                      setLimitAuto(false);
                      setLimitQuoteHuman(e.target.value);
                    }}
                    className="term-input px-3 py-2 font-mono-tech text-sm"
                  />
                </div>
              </div>

              {liveSuggestion && (
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[11px] text-[var(--text-muted)]">
                  <span>
                    LIVE REFERENCE: 1 {baseSymbol} ≈ {liveSuggestion.unitRateHuman} {quoteSymbol}
                  </span>
                  <span>
                    MID-MARKET VALUE: ~{liveSuggestion.spotTotalHuman} {quoteSymbol}
                  </span>
                </div>
              )}

              {offMarketHint && (
                <div className="border border-[#B08D57]/55 bg-[#17140E] p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs text-[#E6D5B8]">
                  <span>{offMarketHint.message}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setLimitManuallyTyped(false);
                      setLimitAuto(true);
                      setLimitQuoteHuman(offMarketHint.suggestedLimitHuman);
                    }}
                    className="border border-[#B08D57] bg-[#0A0B0F] px-2.5 py-1 font-mono-tech text-[10px] uppercase tracking-wider text-[#F2EEE6] hover:bg-[#B08D57] hover:text-[#0A0B0F] transition-colors shrink-0"
                  >
                    Use Market Price ({offMarketHint.suggestedLimitHuman} {quoteSymbol})
                  </button>
                </div>
              )}
            </div>

            {/* Clear Human-Readable Mandate Summary */}
            <div className="border border-[var(--border)] bg-[#171C24] px-4 py-3 font-mono-tech text-xs text-[#C6CBD3]">
              {side === "SELL" ? (
                <span>
                  MANDATE SUMMARY: Deliver{" "}
                  <strong className="text-[#F2EEE6] font-medium">
                    {quantityHuman || "0"} {baseSymbol}
                  </strong>{" "}
                  → Receive at least{" "}
                  <strong className="text-[#F2EEE6] font-medium">
                    {limitQuoteHuman || "0"} {quoteSymbol}
                  </strong>{" "}
                  gross ({feeBps} bps fee deducted on fill).
                </span>
              ) : (
                <span>
                  MANDATE SUMMARY: Acquire{" "}
                  <strong className="text-[#F2EEE6] font-medium">
                    {quantityHuman || "0"} {baseSymbol}
                  </strong>{" "}
                  → Spend at most{" "}
                  <strong className="text-[#F2EEE6] font-medium">
                    {limitQuoteHuman || "0"} {quoteSymbol}
                  </strong>{" "}
                  total.
                </span>
              )}
            </div>

            {/* Strategy, Rounds, Expiry */}
            <div className="border-t border-[var(--border-subtle)] pt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Concession Curve
                </label>
                <select
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value as AgentStrategy)}
                  className="term-input px-3 py-2 font-mono-tech text-xs"
                >
                  <option value="conservative">Conservative</option>
                  <option value="balanced">Balanced</option>
                  <option value="aggressive">Aggressive</option>
                </select>
              </div>

              <div>
                <label className="block font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Max Rounds (1 to 10)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={maxRounds}
                  onChange={(e) => setMaxRounds(Number(e.target.value))}
                  className="term-input px-3 py-2 font-mono-tech text-xs"
                />
              </div>

              <div>
                <label className="block font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Expiry (Hours)
                </label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={expiryHours}
                  onChange={(e) => setExpiryHours(Number(e.target.value))}
                  className="term-input px-3 py-2 font-mono-tech text-xs"
                />
              </div>
            </div>

            {/* Optional Designated Counterparty + Visibility */}
            <div className="border-t border-[var(--border-subtle)] pt-5 space-y-4">
              <div>
                <label className="block font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Designated Counterparty Wallet (Optional Private OTC Lock)
                </label>
                <input
                  type="text"
                  placeholder="Base58 Solana wallet... (leave blank to match any compatible network counterparty)"
                  value={designatedCounterparty}
                  onChange={(e) => setDesignatedCounterparty(e.target.value)}
                  className="term-input px-3 py-2 font-mono-tech text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-[#C6CBD3] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={publicVisibility}
                    onChange={(e) => setPublicVisibility(e.target.checked)}
                    className="accent-[#F2EEE6]"
                  />
                  <span>Publish pair &amp; size to Agent Network</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-[#C6CBD3] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activateNow}
                    onChange={(e) => setActivateNow(e.target.checked)}
                    className="accent-[#F2EEE6]"
                  />
                  <span>Search immediately on launch &amp; re-scan every hour</span>
                </label>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="border border-[var(--error)]/70 bg-[#171113] p-4 text-xs text-[#E6C5C5]">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
              <ShieldCheck className="h-4 w-4 text-[#C6CBD3]" />
              <span>Discovery runs immediately on launch and refreshes automatically every hour.</span>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="term-btn-primary px-6 py-3"
            >
              {submitting
                ? "LAUNCHING & MATCHING…"
                : activateNow
                ? "LAUNCH AGENT & SEARCH →"
                : "SAVE AS DRAFT →"}
            </button>
          </div>
        </form>

        {/* Right Live Simulation & Fee Telemetry Column */}
        <div className="xl:col-span-5 space-y-4">
          {ammComparison && (
            <AmmSavingsBenchmarkCard
              comparison={ammComparison}
              side={side}
              quoteSymbol={quoteSymbol}
              feeBps={feeBps}
            />
          )}

          <ConcessionCurvePreview
            side={side}
            strategy={strategy}
            maxRounds={maxRounds}
            limitHuman={limitQuoteHuman}
            quoteSymbol={quoteSymbol}
          />

          {feePreview && (
            <div className="term-card p-5 font-mono-tech text-xs space-y-3">
              <div className="text-[10px] uppercase tracking-[0.18em] text-[var(--text-muted)] border-b border-[var(--border-subtle)] pb-2.5">
                EXACT BIGINT SETTLEMENT PREVIEW ({feeBps} BPS)
              </div>

              {feePreview.mode === "SELL" ? (
                <div className="space-y-2.5">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Gross Deal Price:</span>
                    <span className="text-[#F2EEE6]">
                      {formatTokenUnits(feePreview.minGrossRequired, quoteDecimals)} {quoteSymbol}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Protocol Fee ({feeBps} bps):</span>
                    <span className="text-[#C6CBD3]">
                      {formatTokenUnits(feePreview.feeOnMinGross, quoteDecimals)} {quoteSymbol}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2.5 border-t border-[var(--border-subtle)] text-[#F2EEE6]">
                    <span>Net Received by Seller:</span>
                    <span>
                      {formatTokenUnits(feePreview.netGuaranteed, quoteDecimals)} {quoteSymbol}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Hard Gross Spend Cap:</span>
                    <span className="text-[#F2EEE6]">
                      {formatTokenUnits(feePreview.maxGross, quoteDecimals)} {quoteSymbol}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Included Protocol Fee:</span>
                    <span className="text-[#C6CBD3]">
                      {formatTokenUnits(feePreview.feeIncluded, quoteDecimals)} {quoteSymbol}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2.5 border-t border-[var(--border-subtle)] text-[#F2EEE6]">
                    <span>Counterparty Seller Net:</span>
                    <span>
                      {formatTokenUnits(feePreview.counterpartyNet, quoteDecimals)} {quoteSymbol}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function CreateAgentPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 font-mono-tech text-xs text-[var(--text-muted)]">
          LOADING…
        </div>
      }
    >
      <CreateAgentFormInner />
    </Suspense>
  );
}
