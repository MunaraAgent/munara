"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUpRight, Check, Copy, Plus, X } from "lucide-react";
import { BRAND } from "@/config/brand";
import { IS_TOKEN_LIVE } from "@/config/token";
import SeedanceScrubStage from "@/components/hero/SeedanceScrubStage";
import {
  DEFAULT_TOKEN_SPOT_USD,
  computeSuggestedLimitQuote,
  fetchLiveSpotPricesUsd,
  getDefaultQuantityForAsset,
} from "@/lib/spotPricing";
import { SOLANA_TOKEN_ADDRESSES, SOLANA_TOKEN_PRESETS } from "@/lib/tokens";

const HERO_BASE_PRESETS = SOLANA_TOKEN_PRESETS.filter(
  (t) => t.symbol !== "USDC" && t.symbol !== "USDT"
);

export function ConvergenceHero() {
  const router = useRouter();
  const runwayRef = useRef<HTMLElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const manualOverrideRef = useRef<number | null>(null);
  const manualTimeoutRef = useRef<number | null>(null);

  const [scrollProgress, setScrollProgress] = useState(0);
  const [manualProgress, setManualProgress] = useState<number | null>(null);
  const [liveProgress, setLiveProgress] = useState(0);

  const [launcherOpen, setLauncherOpen] = useState(false);
  const [quickSide, setQuickSide] = useState<"SELL" | "BUY">("SELL");
  const [quickAssetSym, setQuickAssetSym] = useState("SOL");
  const [quickQty, setQuickQty] = useState("5");
  const [quickSpotPrices, setQuickSpotPrices] =
    useState<Record<string, number>>(DEFAULT_TOKEN_SPOT_USD);
  const [quickSpotByAddr, setQuickSpotByAddr] = useState<Record<string, number>>({});
  const [quickLimitAuto, setQuickLimitAuto] = useState(true);
  const [quickLimit, setQuickLimit] = useState(
    () =>
      computeSuggestedLimitQuote({
        side: "SELL",
        quantityHuman: "5",
        baseSymbol: "SOL",
        quoteSymbol: "USDC",
        quoteDecimals: 6,
      })?.limitQuoteHuman ?? "925.9"
  );
  const [copiedCa, setCopiedCa] = useState(false);

  const selectedHeroAsset =
    HERO_BASE_PRESETS.find((t) => t.symbol === quickAssetSym) ?? HERO_BASE_PRESETS[0];

  useEffect(() => {
    if (!launcherOpen) return;
    let active = true;
    fetchLiveSpotPricesUsd()
      .then((snap) => {
        if (active) {
          setQuickSpotPrices(snap.pricesUsd);
          if (snap.pricesByAddress) setQuickSpotByAddr(snap.pricesByAddress);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [launcherOpen]);

  useEffect(() => {
    if (!quickLimitAuto) return;
    const suggested = computeSuggestedLimitQuote({
      side: quickSide,
      quantityHuman: quickQty,
      baseSymbol: selectedHeroAsset.symbol,
      baseAddress: selectedHeroAsset.address,
      quoteSymbol: "USDC",
      quoteAddress: SOLANA_TOKEN_ADDRESSES.USDC,
      quoteDecimals: 6,
      pricesUsd: quickSpotPrices,
      pricesByAddress: quickSpotByAddr,
    });
    if (suggested) {
      setQuickLimit(suggested.limitQuoteHuman);
    }
  }, [quickLimitAuto, quickSide, quickQty, selectedHeroAsset, quickSpotPrices, quickSpotByAddr]);

  const tokenCa = BRAND.intpContractAddress;

  const handleCopyCa = () => {
    if (!tokenCa) return;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(tokenCa);
    }
    setCopiedCa(true);
    window.setTimeout(() => setCopiedCa(false), 2000);
  };

  useEffect(() => {
    const computeScroll = () => {
      const el = runwayRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const stickyTop = 64;
      const stickyHeight = Math.max(1, window.innerHeight - stickyTop);
      const scrollableDistance = Math.max(1, el.offsetHeight - stickyHeight);
      const travelled = stickyTop - rect.top;
      const normalized = Math.max(0, Math.min(1, travelled / scrollableDistance));
      setScrollProgress(normalized);

      if (manualOverrideRef.current !== null && Math.abs(travelled) > 12) {
        manualOverrideRef.current = null;
        setManualProgress(null);
      }
    };

    computeScroll();
    window.addEventListener("scroll", computeScroll, { passive: true });
    window.addEventListener("resize", computeScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", computeScroll);
      window.removeEventListener("resize", computeScroll);
    };
  }, []);

  const targetProgress = manualProgress !== null ? manualProgress : scrollProgress;
  const pct = Math.round(liveProgress * 100);
  const agreementEstablished = liveProgress >= 0.78;
  const phaseLabel =
    liveProgress < 0.34
      ? "Counterparties discovering bounds"
      : liveProgress < 0.78
      ? "Trajectories negotiating"
      : "Agreement established.";

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    pointerRef.current = {
      x: (nx - 0.5) * 2,
      y: (ny - 0.5) * 2,
    };
  };

  const handleScrubSlider = (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    manualOverrideRef.current = clamped;
    setManualProgress(clamped);
    if (manualTimeoutRef.current) window.clearTimeout(manualTimeoutRef.current);
    manualTimeoutRef.current = window.setTimeout(() => {
      manualOverrideRef.current = null;
      setManualProgress(null);
    }, 6000);
  };

  const handleQuickLaunch = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams({
      side: quickSide,
      baseAddr: selectedHeroAsset.address,
      baseSym: selectedHeroAsset.symbol,
      baseDec: String(selectedHeroAsset.decimals),
      quoteAddr: SOLANA_TOKEN_ADDRESSES.USDC,
      quoteSym: "USDC",
      quoteDec: "6",
      qty: quickQty,
      limit: quickLimit,
    });
    router.push(`/app/create?${params.toString()}`);
  };

  return (
    <section
      ref={runwayRef}
      className="relative h-[265vh] w-full border-b border-white/[0.08] bg-[#020304]"
      aria-label="The Convergence"
    >
      <div
        onMouseMove={handleMouseMove}
        className="sticky top-16 h-[calc(100svh-4rem)] w-full overflow-hidden bg-[#020304] flex flex-col justify-between"
      >
        <SeedanceScrubStage
          targetProgress={targetProgress}
          pointerRef={pointerRef}
          onLiveProgress={setLiveProgress}
        />

        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(90deg, #020304 0%, #020304 33%, rgba(2,3,4,0.72) 45%, rgba(2,3,4,0.08) 58%, rgba(2,3,4,0) 70%)",
          }}
        />

        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(2,3,4,0.55) 0%, rgba(2,3,4,0) 16%, rgba(2,3,4,0) 80%, #07080B 100%)",
          }}
        />

        <div
          className="pointer-events-none hidden xl:flex flex-col items-end gap-2.5 absolute right-7 top-1/2 -translate-y-1/2 z-20 font-mono-tech"
          aria-hidden="true"
        >
          <span
            className={`text-[9px] tracking-[0.22em] transition-colors duration-300 ${
              liveProgress < 0.34 ? "text-[#F2EEE6]" : "text-[#6E737D]"
            }`}
          >
            01 // SEPARATED
          </span>
          <div className="relative h-28 w-[2px] bg-white/[0.12] overflow-hidden">
            <div
              className="w-full transition-colors duration-300"
              style={{
                height: `${Math.max(4, pct)}%`,
                backgroundColor: agreementEstablished ? "#B08D57" : "#F2EEE6",
              }}
            />
          </div>
          <span
            className={`text-[9px] tracking-[0.22em] transition-colors duration-300 ${
              agreementEstablished ? "text-[#B08D57]" : "text-[#6E737D]"
            }`}
          >
            03 // CONVERGED
          </span>
        </div>

        <div className="relative z-10 mx-auto w-full max-w-7xl px-6 pt-6 sm:px-10 lg:px-12 flex justify-end">
          <div className="inline-flex items-center gap-3.5 border border-white/[0.12] bg-[#090B10]/85 backdrop-blur-md px-4 py-2">
            <span
              className={`h-1.5 w-1.5 rounded-full transition-all duration-500 ${
                agreementEstablished
                  ? "bg-[#B08D57] shadow-[0_0_10px_rgba(176,141,87,0.95)]"
                  : "bg-[#4D8B84]"
              }`}
            />
            <span className="font-mono-tech text-[11px] tracking-[0.12em] text-[#F2EEE6]">
              {phaseLabel}
            </span>

            <input
              type="range"
              min={0}
              max={100}
              value={pct}
              onChange={(e) => handleScrubSlider(Number(e.target.value) / 100)}
              aria-label="Scrub trajectory convergence"
              className="hidden sm:block w-20 accent-[#F2EEE6] cursor-pointer h-0.5 bg-white/20 appearance-none"
            />

            <span className="font-mono-tech text-[11px] text-[#CFC7BA] tabular-nums w-9 text-right">
              {pct}%
            </span>
          </div>
        </div>

        <div className="relative z-10 mx-auto w-full max-w-7xl px-6 sm:px-10 lg:px-12 my-auto py-5">
          <div className="max-w-xl space-y-5">
            <div className="space-y-3.5">
              <div className="inline-flex items-center gap-2.5 font-mono-tech text-[11px] uppercase tracking-[0.24em] text-[#C6CBD3]">
                <span className="inline-block h-1.5 w-1.5 bg-[#4D8B84]" />
                <span>SOLANA MAINNET · OTC NEGOTIATION PROTOCOL</span>
              </div>

              <h1 className="text-[2.65rem] sm:text-[4rem] lg:text-[4.65rem] font-medium tracking-[-0.04em] leading-[1.04] text-[#F2EEE6]">
                Where Agents
                <br />
                <span
                  className={`transition-colors duration-500 ${
                    agreementEstablished ? "text-[#E6D5B8]" : "text-[#C6CBD3]"
                  }`}
                >
                  Reach Agreement.
                </span>
              </h1>

              <p className="max-w-md text-[14.5px] sm:text-[15.5px] leading-[1.64] text-[#DED8CC]">
                {BRAND.supportingLines[0]} Non-custodial agents discover counterparties,
                negotiate within deterministic net-floor bounds, and stage atomic co-signed
                Native SOL &amp; SPL OTC settlements.
              </p>
            </div>

            <div className="space-y-3">
              {launcherOpen ? (
                <form
                  onSubmit={handleQuickLaunch}
                  className="w-full max-w-lg border border-white/22 bg-[#0D1017]/95 backdrop-blur-xl p-5 space-y-4 shadow-2xl"
                >
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <span className="font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#F2EEE6]">
                      01 / CONFIGURE AGENT MANDATE
                    </span>
                    <button
                      type="button"
                      onClick={() => setLauncherOpen(false)}
                      className="text-[#A29889] hover:text-[#F2EEE6] p-1"
                      aria-label="Close mandate drawer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block font-mono-tech text-[10px] uppercase tracking-wider text-[#CFC7BA] mb-1">
                        Side
                      </label>
                      <select
                        value={quickSide}
                        onChange={(e) => setQuickSide(e.target.value as "SELL" | "BUY")}
                        aria-label="Mandate Side"
                        className="w-full border border-[var(--border)] bg-[#080A0E] px-2.5 py-2 font-mono-tech text-xs text-[#F2EEE6]"
                      >
                        <option value="SELL">SELL</option>
                        <option value="BUY">BUY</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-mono-tech text-[10px] uppercase tracking-wider text-[#CFC7BA] mb-1">
                        Asset
                      </label>
                      <select
                        value={quickAssetSym}
                        onChange={(e) => {
                          const sym = e.target.value;
                          setQuickAssetSym(sym);
                          setQuickQty(getDefaultQuantityForAsset(sym));
                          setQuickLimitAuto(true);
                        }}
                        aria-label="Mandate Asset"
                        className="w-full border border-[var(--border)] bg-[#080A0E] px-2.5 py-2 font-mono-tech text-xs text-[#F2EEE6]"
                      >
                        {HERO_BASE_PRESETS.map((t) => (
                          <option key={t.symbol} value={t.symbol}>
                            {t.symbol}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-mono-tech text-[10px] uppercase tracking-wider text-[#CFC7BA] mb-1">
                        Qty ({selectedHeroAsset.symbol})
                      </label>
                      <input
                        type="text"
                        value={quickQty}
                        onChange={(e) => setQuickQty(e.target.value)}
                        aria-label="Quantity"
                        className="w-full border border-[var(--border)] bg-[#080A0E] px-2.5 py-2 font-mono-tech text-xs text-[#F2EEE6]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block font-mono-tech text-[10px] uppercase tracking-wider text-[#CFC7BA]">
                          {quickSide === "SELL" ? "Min (USDC)" : "Max (USDC)"}
                        </label>
                        {!quickLimitAuto && (
                          <button
                            type="button"
                            onClick={() => setQuickLimitAuto(true)}
                            className="font-mono-tech text-[9px] uppercase tracking-wider text-[#4D8B84] hover:text-[#8ED6CE]"
                          >
                            Auto Spot
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={quickLimit}
                        onChange={(e) => {
                          setQuickLimitAuto(false);
                          setQuickLimit(e.target.value);
                        }}
                        aria-label="Limit Quote Amount"
                        className="w-full border border-[var(--border)] bg-[#080A0E] px-2.5 py-2 font-mono-tech text-xs text-[#F2EEE6]"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="font-mono-tech text-[10px] text-[#A29889]">
                      SOLANA MAINNET · 20 / 10 BPS SETTLEMENT FEE
                    </span>
                    <button
                      type="submit"
                      className="bg-[#F2EEE6] text-[#0A0B0F] px-4 py-2 font-mono-tech text-[11px] font-medium uppercase tracking-[0.18em] hover:bg-white transition-colors"
                    >
                      Open in Terminal →
                    </button>
                  </div>
                </form>
              ) : (
                <div className="inline-flex flex-wrap items-stretch border border-white/22 bg-[#0C0F15]/92 backdrop-blur-xl">
                  <button
                    type="button"
                    onClick={() => setLauncherOpen(true)}
                    className="group flex items-center gap-5 px-6 py-3.5 text-left hover:bg-white/[0.06] transition-colors"
                  >
                    <span className="font-mono-tech text-xs tracking-[0.2em] text-[#4D8B84]">
                      01 /
                    </span>
                    <span className="font-mono-tech text-xs uppercase tracking-[0.22em] text-[#F2EEE6]">
                      DEPLOY AN AGENT
                    </span>
                    <Plus className="h-3.5 w-3.5 text-[#C6CBD3] group-hover:rotate-90 transition-transform duration-300 ml-1" />
                  </button>

                  <Link
                    href="/app"
                    className="flex items-center gap-2.5 border-l border-white/15 px-6 py-3.5 font-mono-tech text-xs uppercase tracking-[0.2em] text-[#DED8CC] hover:text-[#F2EEE6] hover:bg-white/[0.06] transition-colors"
                  >
                    <span>Terminal</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              )}

              <div id="hero-settlement-bar">
                {IS_TOKEN_LIVE && tokenCa ? (
                  <div className="w-full max-w-xl border border-[#B08D57]/40 bg-[#0A0D13]/92 backdrop-blur-xl px-4 py-3 shadow-[0_12px_40px_rgba(0,0,0,0.55)]">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 font-mono-tech text-[10px] uppercase tracking-[0.22em] text-[#B08D57]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[#B08D57] shadow-[0_0_8px_rgba(176,141,87,0.9)]" />
                          <span>{BRAND.tokenSymbol} SPL MINT · SOLANA MAINNET</span>
                        </div>
                        <code className="block font-mono-tech text-[11px] sm:text-xs text-[#F2EEE6] select-all break-all leading-snug">
                          {tokenCa}
                        </code>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handleCopyCa}
                          aria-label={`Copy ${BRAND.tokenSymbol} address`}
                          className="inline-flex items-center gap-1.5 border border-white/18 bg-white/[0.04] hover:bg-white/[0.1] hover:border-white/35 px-3 py-2.5 font-mono-tech text-[11px] uppercase tracking-[0.16em] text-[#F2EEE6] transition-colors cursor-pointer"
                        >
                          {copiedCa ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[#4D8B84]" />
                              <span className="text-[#8ED6CE]">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5 text-[#C6CBD3]" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>

                        {BRAND.tokenBuyUrl ? (
                          <a
                            href={BRAND.tokenBuyUrl}
                            target="_blank"
                            rel="noopener"
                            className="inline-flex items-center gap-2 bg-[#B08D57] hover:bg-[#C39E64] text-[#0A0B0F] px-4 py-2.5 font-mono-tech text-[11px] font-semibold uppercase tracking-[0.18em] transition-colors"
                          >
                            <span>{BRAND.tokenBuyLabel}</span>
                            <ArrowUpRight className="h-3.5 w-3.5 stroke-[2.2]" />
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              <div
                className={`inline-flex items-center gap-2.5 font-mono-tech text-[10px] uppercase tracking-[0.22em] text-[#A29889] transition-opacity duration-500 ${
                  liveProgress > 0.14 ? "opacity-0 pointer-events-none" : "opacity-90"
                }`}
              >
                <ArrowDown className="h-3 w-3 text-[#4D8B84] animate-bounce" />
                <span>Scroll to converge mandates</span>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 border-t border-white/[0.08] bg-[#07080B]/92">
          <div className="h-[1.5px] w-full bg-white/[0.04]">
            <div
              className="h-full transition-colors duration-300"
              style={{
                width: `${pct}%`,
                backgroundColor: agreementEstablished ? "#B08D57" : "#4D8B84",
              }}
            />
          </div>

          <div className="mx-auto max-w-7xl px-6 sm:px-10 lg:px-12 py-4 grid grid-cols-2 md:grid-cols-4 gap-6 font-mono-tech">
            <div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-[#A29889]">
                NETWORK
              </div>
              <div className="mt-0.5 text-xs text-[#F2EEE6]">Solana Mainnet (400ms)</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-[#A29889]">
                PROTOCOL FEE
              </div>
              <div className="mt-0.5 text-xs text-[#F2EEE6]">
                {IS_TOKEN_LIVE ? `20 bps · 10 bps (${BRAND.tokenSymbol})` : "20 bps · 10 bps Partner"}
              </div>
            </div>
            <div className="hidden md:block">
              <div className="text-[10px] uppercase tracking-[0.2em] text-[#A29889]">
                MANDATE PRIVACY
              </div>
              <div className="mt-0.5 text-xs text-[#F2EEE6]">Zero Limit Leakage</div>
            </div>
            <div className="hidden md:block text-right">
              <div className="text-[10px] uppercase tracking-[0.2em] text-[#A29889]">
                CUSTODY MODEL
              </div>
              <div className="mt-0.5 text-xs text-[#F2EEE6]">100% Wallet-Authorized</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
