"use client";

import React, { useEffect, useRef } from "react";

const TOTAL_FRAMES = 96;
const FRAME_WIDTH = 1280;
const FRAME_HEIGHT = 720;

function frameSrc(index: number): string {
  const clamped = Math.max(0, Math.min(TOTAL_FRAMES - 1, index));
  return `/hero-frames/f_${String(clamped).padStart(3, "0")}.webp`;
}

export interface SeedanceScrubStageProps {
  /** Normalized target progress [0..1] driven by scroll or manual slider */
  targetProgress: number;
  /** Pointer offset [-1..1] for subtle parallax depth */
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
  /** Callback reporting smoothed live progress [0..1] */
  onLiveProgress?: (value: number) => void;
}

export default function SeedanceScrubStage({
  targetProgress,
  pointerRef,
  onLiveProgress,
}: SeedanceScrubStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageTransformRef = useRef<HTMLDivElement | null>(null);
  const imagesRef = useRef<(HTMLImageElement | null)[]>(
    Array.from({ length: TOTAL_FRAMES }, () => null)
  );
  const loadedMaskRef = useRef<boolean[]>(
    Array.from({ length: TOTAL_FRAMES }, () => false)
  );
  const targetRef = useRef<number>(targetProgress);
  const smoothRef = useRef<number>(targetProgress);
  const smoothPtrRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastDrawnFrameRef = useRef<number>(-1);
  const lastReportedRef = useRef<number>(-1);

  useEffect(() => {
    targetRef.current = Math.max(0, Math.min(1, targetProgress));
  }, [targetProgress]);

  useEffect(() => {
    let cancelled = false;

    const loadFrame = (idx: number): Promise<void> =>
      new Promise((resolve) => {
        if (cancelled || loadedMaskRef.current[idx]) {
          resolve();
          return;
        }
        const img = new Image();
        img.decoding = "async";
        img.src = frameSrc(idx);
        img.onload = () => {
          if (!cancelled) {
            imagesRef.current[idx] = img;
            loadedMaskRef.current[idx] = true;
            // Force redraw if this frame is closer to current smooth position
            lastDrawnFrameRef.current = -1;
          }
          resolve();
        };
        img.onerror = () => resolve();
      });

    // Wave 1: Load anchor keyframes first (instant scrub readiness in <100ms)
    const anchors = [0, 95, 48, 24, 72, 12, 36, 60, 84, 6, 18, 30, 42, 54, 66, 78, 90];
    (async () => {
      await loadFrame(0);
      await Promise.all(anchors.slice(1).map(loadFrame));
      if (cancelled) return;

      // Wave 2: Stream remaining frames in concurrency-friendly batches of 12
      const remaining: number[] = [];
      for (let i = 0; i < TOTAL_FRAMES; i++) {
        if (!loadedMaskRef.current[i]) remaining.push(i);
      }
      const batchSize = 12;
      for (let i = 0; i < remaining.length; i += batchSize) {
        if (cancelled) break;
        await Promise.all(remaining.slice(i, i + batchSize).map(loadFrame));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const findNearestLoaded = (desiredIdx: number): number => {
      if (loadedMaskRef.current[desiredIdx]) return desiredIdx;
      for (let delta = 1; delta < TOTAL_FRAMES; delta++) {
        const left = desiredIdx - delta;
        if (left >= 0 && loadedMaskRef.current[left]) return left;
        const right = desiredIdx + delta;
        if (right < TOTAL_FRAMES && loadedMaskRef.current[right]) return right;
      }
      return -1;
    };

    const drawFrame = (frameIdx: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const img = imagesRef.current[frameIdx];
      if (!img) return;

      if (canvas.width !== FRAME_WIDTH || canvas.height !== FRAME_HEIGHT) {
        canvas.width = FRAME_WIDTH;
        canvas.height = FRAME_HEIGHT;
      }
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) return;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      lastDrawnFrameRef.current = frameIdx;
    };

    const tick = (now: number) => {
      const rawTarget = targetRef.current;

      // Subtle idle micro-breathing when parked near top of page (rawTarget < 0.02)
      let effectiveTarget = rawTarget;
      if (!reducedMotion && rawTarget < 0.015) {
        effectiveTarget = 0.035 + 0.035 * Math.sin(now * 0.0014);
      }

      // Tactile inertial spring-damping for physical weight during wheel/trackpad scroll
      const lerpFactor = reducedMotion ? 1 : 0.15;
      smoothRef.current += (effectiveTarget - smoothRef.current) * lerpFactor;
      if (Math.abs(effectiveTarget - smoothRef.current) < 0.0004) {
        smoothRef.current = effectiveTarget;
      }

      const progress = Math.max(0, Math.min(1, smoothRef.current));
      const desiredFrame = Math.round(progress * (TOTAL_FRAMES - 1));
      const actualFrame = findNearestLoaded(desiredFrame);

      if (actualFrame !== -1 && actualFrame !== lastDrawnFrameRef.current) {
        drawFrame(actualFrame);
      }

      // Subtle architectural parallax + micro-scale swell as ring converges
      if (stageTransformRef.current && !reducedMotion) {
        smoothPtrRef.current.x +=
          (pointerRef.current.x - smoothPtrRef.current.x) * 0.06;
        smoothPtrRef.current.y +=
          (pointerRef.current.y - smoothPtrRef.current.y) * 0.06;
        const px = smoothPtrRef.current.x * -10;
        const py = smoothPtrRef.current.y * -7;
        const scale = 1.04 + progress * 0.045;
        stageTransformRef.current.style.transform = `translate3d(${px.toFixed(
          2
        )}px, ${py.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
      }

      if (onLiveProgress && Math.abs(progress - lastReportedRef.current) > 0.004) {
        lastReportedRef.current = progress;
        onLiveProgress(progress);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [onLiveProgress, pointerRef]);

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      {/* Shifted right on desktop so left editorial typography sits on pure studio black */}
      <div className="absolute inset-0 flex items-center justify-center lg:translate-x-[17%] xl:translate-x-[18%]">
        <div
          ref={stageTransformRef}
          className="relative w-[135vw] max-w-none sm:w-[115vw] lg:w-[86vw] xl:w-[80vw] aspect-video will-change-transform"
          style={{
            WebkitMaskImage:
              "radial-gradient(ellipse 68% 78% at 50% 50%, #000 50%, rgba(0,0,0,0.72) 72%, transparent 96%)",
            maskImage:
              "radial-gradient(ellipse 68% 78% at 50% 50%, #000 50%, rgba(0,0,0,0.72) 72%, transparent 96%)",
          }}
        >
          <canvas
            ref={canvasRef}
            width={FRAME_WIDTH}
            height={FRAME_HEIGHT}
            className="h-full w-full object-cover"
          />
        </div>
      </div>
    </div>
  );
}
