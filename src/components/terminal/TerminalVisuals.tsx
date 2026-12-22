"use client";

import React, { useEffect, useRef, useState } from "react";
import type { AgentStrategy, PublicAgentView } from "@/lib/types";
import { formatTokenUnits } from "@/lib/math";

/* ============================================================================
   1. ARCHITECTURAL GRID FIELD
      Restrained, static monochromatic drafting grid over Obsidian (#0A0B0F).
      Zero colored glows, zero decorative animations or floating particles.
   ============================================================================ */
export function TerminalAmbientField() {
  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 arch-grid opacity-80"
      aria-hidden="true"
    />
  );
}

/* ============================================================================
   2. ARCHITECTURAL CONVERGENCE INSTRUMENT
      Echoes the sculptural ribbed geometry of the landing page ("The Convergence")
      in pure Ivory (#F2EEE6) & Mercury Silver (#C6CBD3), reserving Muted Teal
      (#4D8B84) strictly for active agent presence and Muted Gold (#B08D57)
      strictly for pending agreement states.
   ============================================================================ */
export function ProtocolRadarCanvas({
  activeCount = 0,
  agreedCount = 0,
  compact = false,
}: {
  activeCount?: number;
  agreedCount?: number;
  compact?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    const size = compact ? 220 : 280;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    let rafId = 0;
    const cx = size / 2;
    const cy = size / 2;
    const R = size * 0.39;

    const render = (now: number) => {
      const t = now * 0.001;
      ctx.clearRect(0, 0, size, size);

      // Architectural datum circles in Mercury Silver
      for (let i = 1; i <= 3; i++) {
        ctx.strokeStyle = `rgba(198, 203, 211, ${0.06 + i * 0.03})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, (R * i) / 3, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Precision crosshair ticks
      ctx.strokeStyle = "rgba(198, 203, 211, 0.12)";
      ctx.beginPath();
      ctx.moveTo(cx - R * 1.1, cy);
      ctx.lineTo(cx + R * 1.1, cy);
      ctx.moveTo(cx, cy - R * 1.1);
      ctx.lineTo(cx, cy + R * 1.1);
      ctx.stroke();

      // Monochromatic ribbed crescents (Ivory & Mercury Silver, matching landing sculpture)
      const convProgress =
        agreedCount > 0
          ? 0.94
          : reducedMotion
          ? 0.62
          : 0.52 + 0.24 * (0.5 + 0.5 * Math.sin(t * 0.55));
      const spread = (1 - convProgress) * (size * 0.09);

      const fins = 34;
      for (let i = 0; i < fins; i++) {
        const u = i / (fins - 1);
        const profile = Math.sin(u * Math.PI);
        const rIn = R * 0.63;
        const rOut = R * (0.85 + 0.06 * profile);

        const angleLeft = Math.PI * 0.58 + u * Math.PI * 0.84;
        const x1 = cx - spread + Math.cos(angleLeft) * rIn;
        const y1 = cy + Math.sin(angleLeft) * rIn;
        const x2 = cx - spread + Math.cos(angleLeft) * rOut;
        const y2 = cy + Math.sin(angleLeft) * rOut;

        ctx.strokeStyle = `rgba(242, 238, 230, ${(0.2 + 0.55 * profile).toFixed(3)})`;
        ctx.lineWidth = 1.35;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        const angleRight = -Math.PI * 0.42 + u * Math.PI * 0.84;
        const bx1 = cx + spread + Math.cos(angleRight) * rIn;
        const by1 = cy + Math.sin(angleRight) * rIn;
        const bx2 = cx + spread + Math.cos(angleRight) * rOut;
        const by2 = cy + Math.sin(angleRight) * rOut;

        ctx.strokeStyle = `rgba(198, 203, 211, ${(0.2 + 0.52 * profile).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(bx1, by1);
        ctx.lineTo(bx2, by2);
        ctx.stroke();
      }

      // Restrained center state marker (no radial glow)
      ctx.strokeStyle =
        agreedCount > 0
          ? "rgba(176, 141, 87, 0.7)"
          : activeCount > 0
          ? "rgba(77, 139, 132, 0.7)"
          : "rgba(198, 203, 211, 0.35)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle =
        agreedCount > 0 ? "#B08D57" : activeCount > 0 ? "#4D8B84" : "#F2EEE6";
      ctx.beginPath();
      ctx.arc(cx, cy, 3, 0, Math.PI * 2);
      ctx.fill();

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeCount, agreedCount, compact]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: compact ? 220 : 280, height: compact ? 220 : 280 }}
      className="mx-auto block select-none"
      aria-hidden="true"
    />
  );
}

/* ============================================================================
   3. INSTITUTIONAL CONCESSION CURVE CHART (Create Agent Builder)
      Monochromatic Ivory & Mercury Silver curve over Obsidian/Coal.
   ============================================================================ */
export function ConcessionCurvePreview({
  side,
  strategy,
  maxRounds,
  limitHuman,
  quoteSymbol,
}: {
  side: "SELL" | "BUY";
  strategy: AgentStrategy;
  maxRounds: number;
  limitHuman: string;
  quoteSymbol: string;
}) {
  const rounds = Math.max(2, Math.min(10, maxRounds || 5));
  const exponent =
    strategy === "conservative" ? 2.2 : strategy === "balanced" ? 1.35 : 0.72;
  const spreadPct =
    strategy === "conservative" ? 0.12 : strategy === "balanced" ? 0.085 : 0.055;

  const baseLimit = Math.max(0, Number(limitHuman) || 1000);

  const points = Array.from({ length: rounds }, (_, idx) => {
    const progress = idx / Math.max(1, rounds - 1);
    const conceded = Math.pow(progress, exponent);
    const factor =
      side === "SELL"
        ? 1 + spreadPct * (1 - conceded)
        : 1 - spreadPct * (1 - conceded);
    const val = baseLimit * factor;
    const x = 34 + progress * 292;
    const norm = 1 - conceded;
    const y = side === "SELL" ? 28 + (1 - norm) * 76 : 104 - (1 - norm) * 76;
    return { round: idx + 1, x, y, val };
  });

  const pathD = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const limitY = side === "SELL" ? 104 : 28;

  return (
    <div className="term-card p-5 space-y-3">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5 font-mono-tech text-[10px] uppercase tracking-[0.18em]">
        <span className="text-[#C6CBD3]">
          CONCESSION SCHEDULE · {strategy.toUpperCase()}
        </span>
        <span className="text-[#F2EEE6]">
          {rounds} ROUNDS · {side === "SELL" ? "FLOOR" : "CAP"} LOCKED
        </span>
      </div>

      <svg viewBox="0 0 360 132" className="w-full h-32 overflow-visible">
        <defs>
          <linearGradient id="curveMonoGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#C6CBD3" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#C6CBD3" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Horizontal reference grid */}
        {[28, 66, 104].map((gy) => (
          <line
            key={gy}
            x1="28"
            y1={gy}
            x2="334"
            y2={gy}
            stroke="rgba(198,203,211,0.09)"
            strokeWidth="1"
          />
        ))}

        {/* Hard Reservation Boundary Line */}
        <line
          x1="28"
          y1={limitY}
          x2="334"
          y2={limitY}
          stroke="#C6CBD3"
          strokeOpacity="0.65"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
        <text
          x="332"
          y={side === "SELL" ? limitY + 13 : limitY - 6}
          fill="#C6CBD3"
          fontSize="8.5"
          textAnchor="end"
          fontFamily="monospace"
        >
          HARD {side === "SELL" ? "MIN NET" : "MAX GROSS"}:{" "}
          {baseLimit.toLocaleString()} {quoteSymbol}
        </text>

        {/* Subtle area fill */}
        <path
          d={`${pathD} L ${points[points.length - 1].x} 114 L ${points[0].x} 114 Z`}
          fill="url(#curveMonoGrad)"
        />

        {/* Crisp Ivory trajectory curve */}
        <path
          d={pathD}
          fill="none"
          stroke="#F2EEE6"
          strokeWidth="1.75"
          className="transition-all duration-200"
        />

        {/* Round waypoints */}
        {points.map((pt, i) => (
          <g key={pt.round}>
            <circle
              cx={pt.x}
              cy={pt.y}
              r={i === points.length - 1 ? 3.8 : 2.8}
              fill="#0A0B0F"
              stroke="#F2EEE6"
              strokeWidth="1.5"
            />
            <text
              x={pt.x}
              y="124"
              fill="#8A919E"
              fontSize="8"
              textAnchor="middle"
              fontFamily="monospace"
            >
              R{pt.round}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

/* ============================================================================
   4. ARCHITECTURAL TOPOLOGY GRAPH (Agent Network)
      Monochromatic Coal/Graphite mandate nodes, Muted Teal (#4D8B84) active dots,
      and Muted Gold (#B08D57) conduits reserved strictly for pending negotiations.
   ============================================================================ */
export interface TopologyLinkItem {
  id: string;
  sellerAgentId: string;
  buyerAgentId: string;
  pair: string;
  currentRound: number;
  maxRounds: number;
  status: string;
}

export function LiveNetworkTopology({
  sellers,
  buyers,
  links,
}: {
  sellers: PublicAgentView[];
  buyers: PublicAgentView[];
  links: TopologyLinkItem[];
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const posMap = new Map<string, { x: number; y: number }>();
  sellers.forEach((s, idx) => {
    const y = 72 + ((idx + 0.5) / Math.max(1, sellers.length)) * 224;
    posMap.set(s.id, { x: 165, y });
  });
  buyers.forEach((b, idx) => {
    const y = 72 + ((idx + 0.5) / Math.max(1, buyers.length)) * 224;
    posMap.set(b.id, { x: 675, y });
  });

  return (
    <div className="term-card p-5 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-2 border-b border-[var(--border-subtle)] font-mono-tech text-[10px] uppercase tracking-[0.18em]">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-[#F2EEE6]">
            <span className="text-[#C6CBD3]">↑</span>
            <span>SELL MANDATES ({sellers.length})</span>
          </span>
          <span className="text-[#C6CBD3]/25">|</span>
          <span className="inline-flex items-center gap-1.5 text-[#F2EEE6]">
            <span className="text-[#C6CBD3]">↓</span>
            <span>BUY MANDATES ({buyers.length})</span>
          </span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[#C6CBD3]">
          {links.length > 0 && (
            <span className="inline-block h-1.5 w-1.5 rotate-45 bg-[#B08D57]" />
          )}
          <span>ACTIVE NEGOTIATION CONDUITS: {links.length}</span>
        </span>
      </div>

      <svg
        viewBox="0 0 840 340"
        className="w-full h-auto max-h-[360px]"
        role="img"
        aria-label="Agent network topology"
      >
        {/* Central Matching Axis */}
        <circle
          cx="420"
          cy="180"
          r="88"
          fill="none"
          stroke="rgba(198,203,211,0.09)"
          strokeDasharray="3 6"
        />
        <circle
          cx="420"
          cy="180"
          r="48"
          fill="none"
          stroke="rgba(198,203,211,0.16)"
        />
        <line
          x1="420"
          y1="30"
          x2="420"
          y2="324"
          stroke="rgba(198,203,211,0.09)"
          strokeDasharray="3 6"
        />
        <text
          x="420"
          y="22"
          fill="#8A919E"
          fontSize="8.5"
          textAnchor="middle"
          fontFamily="monospace"
          letterSpacing="2"
        >
          DETERMINISTIC MATCHING AXIS
        </text>

        {/* Pending Negotiation Conduits (Muted Gold #B08D57) */}
        {links.map((lk) => {
          const pS = posMap.get(lk.sellerAgentId);
          const pB = posMap.get(lk.buyerAgentId);
          if (!pS || !pB) return null;
          const agreed = lk.status === "Agreed";
          const color = "#B08D57";
          const highlighted =
            !hoveredId ||
            hoveredId === lk.sellerAgentId ||
            hoveredId === lk.buyerAgentId;
          const d = `M ${pS.x + 82} ${pS.y} C 330 ${pS.y}, 510 ${pB.y}, ${pB.x - 82} ${pB.y}`;

          return (
            <g key={lk.id} opacity={highlighted ? 1 : 0.25}>
              <path d={d} fill="none" stroke={color} strokeOpacity="0.22" strokeWidth="2.5" />
              <path
                d={d}
                fill="none"
                stroke={color}
                strokeWidth="1.4"
                className={agreed ? "" : "term-dash-animate"}
              />
              <rect
                x="382"
                y={(pS.y + pB.y) / 2 - 10}
                width="76"
                height="20"
                fill="#11141A"
                stroke={color}
                strokeOpacity="0.65"
                strokeWidth="1"
              />
              <text
                x="420"
                y={(pS.y + pB.y) / 2 + 3.5}
                fill="#F2EEE6"
                fontSize="8.5"
                textAnchor="middle"
                fontFamily="monospace"
              >
                {agreed ? "◆ AGREED" : `◆ R${lk.currentRound}/${lk.maxRounds}`}
              </text>
            </g>
          );
        })}

        {/* Seller Mandate Nodes */}
        {sellers.map((s) => {
          const pos = posMap.get(s.id)!;
          const active = hoveredId === s.id;
          return (
            <g
              key={s.id}
              onMouseEnter={() => setHoveredId(s.id)}
              onMouseLeave={() => setHoveredId(null)}
              className="cursor-pointer"
            >
              <rect
                x={pos.x - 82}
                y={pos.y - 22}
                width="164"
                height="44"
                fill={active ? "#171C24" : "#11141A"}
                stroke={active ? "#F2EEE6" : "rgba(198,203,211,0.28)"}
                strokeWidth="1"
              />
              <circle cx={pos.x + 82} cy={pos.y} r="3" fill="#4D8B84" />
              <text
                x={pos.x - 70}
                y={pos.y - 4}
                fill="#F2EEE6"
                fontSize="10"
                fontFamily="monospace"
              >
                {s.name.slice(0, 19)}
              </text>
              <text
                x={pos.x - 70}
                y={pos.y + 11}
                fill="#C6CBD3"
                fontSize="8.5"
                fontFamily="monospace"
              >
                ↑ SELL {formatTokenUnits(s.quantityRaw, s.baseTokenDecimals)} {s.baseTokenSymbol}
              </text>
            </g>
          );
        })}

        {/* Buyer Mandate Nodes */}
        {buyers.map((b) => {
          const pos = posMap.get(b.id)!;
          const active = hoveredId === b.id;
          return (
            <g
              key={b.id}
              onMouseEnter={() => setHoveredId(b.id)}
              onMouseLeave={() => setHoveredId(null)}
              className="cursor-pointer"
            >
              <rect
                x={pos.x - 82}
                y={pos.y - 22}
                width="164"
                height="44"
                fill={active ? "#171C24" : "#11141A"}
                stroke={active ? "#F2EEE6" : "rgba(198,203,211,0.28)"}
                strokeWidth="1"
              />
              <circle cx={pos.x - 82} cy={pos.y} r="3" fill="#4D8B84" />
              <text
                x={pos.x - 70}
                y={pos.y - 4}
                fill="#F2EEE6"
                fontSize="10"
                fontFamily="monospace"
              >
                {b.name.slice(0, 19)}
              </text>
              <text
                x={pos.x - 70}
                y={pos.y + 11}
                fill="#C6CBD3"
                fontSize="8.5"
                fontFamily="monospace"
              >
                ↓ BUY {formatTokenUnits(b.quantityRaw, b.baseTokenDecimals)} {b.baseTokenSymbol}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
