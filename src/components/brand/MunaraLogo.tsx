import React from "react";
import { BRAND } from "@/config/brand";

interface MunaraLogoProps {
  variant?: "header" | "full" | "symbol" | "footer";
  className?: string;
}

export function MunaraLogo({
  variant = "header",
  className = "",
}: MunaraLogoProps) {
  if (variant === "symbol") {
    return (
      <svg
        viewBox={BRAND.monogramViewBox}
        className={`inline-block shrink-0 ${className || "h-7 w-7"}`}
        role="img"
        aria-label={BRAND.name}
      >
        <path
          fill="#F2EEE6"
          fillRule="evenodd"
          clipRule="evenodd"
          d={BRAND.monogramPath}
        />
      </svg>
    );
  }

  if (variant === "full" || variant === "footer") {
    const isFooter = variant === "footer";
    return (
      <span
        className={`inline-flex items-center gap-3.5 select-none ${className}`}
        aria-label={BRAND.name}
      >
        <span
          className={`font-semibold tracking-[-0.03em] leading-none text-[var(--text-primary)] ${
            isFooter ? "text-2xl" : "text-3xl"
          }`}
        >
          {BRAND.name}
        </span>
        <span
          className={`w-px bg-[var(--border)] ${isFooter ? "h-8" : "h-10"}`}
          aria-hidden="true"
        />
        <svg
          viewBox={BRAND.monogramViewBox}
          className={isFooter ? "h-9 w-9 shrink-0" : "h-11 w-11 shrink-0"}
          aria-hidden="true"
        >
          <path
            fill="#F2EEE6"
            fillRule="evenodd"
            clipRule="evenodd"
            d={BRAND.monogramPath}
          />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-2.5 select-none ${className}`}
      aria-label={BRAND.name}
    >
      <span className="text-[18px] font-semibold tracking-[-0.026em] leading-none text-[var(--text-primary)]">
        {BRAND.name}
      </span>
      <span className="h-6 w-px bg-[var(--border)]" aria-hidden="true" />
      <svg
        viewBox={BRAND.monogramViewBox}
        className="h-6 w-6 shrink-0"
        aria-hidden="true"
      >
        <path
          fill="#F2EEE6"
          fillRule="evenodd"
          clipRule="evenodd"
          d={BRAND.monogramPath}
        />
      </svg>
    </span>
  );
}

export const MunaraLogo = MunaraLogo;
