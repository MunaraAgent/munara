"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";
import { TOKEN_CA } from "@/config/token";

export function CopyContractButton({
  address = "",
  fallbackAddress = "",
  compact = false,
  label = "Copy CA",
  className = "",
}: {
  address?: string;
  fallbackAddress?: string;
  compact?: boolean;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const target = (address || fallbackAddress || TOKEN_CA || "").trim();

  if (!target) return null;

  const handleCopy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(target);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label="Copy token mint address"
      className={
        className ||
        (compact
          ? "inline-flex items-center gap-1.5 border border-[var(--border)] bg-[#11151E] hover:border-[#F2EEE6] px-2.5 py-1.5 font-mono-tech text-[11px] uppercase tracking-wider text-[#F2EEE6] transition-colors"
          : "inline-flex items-center gap-1.5 border border-[var(--border)] bg-[#171C24] hover:border-[#F2EEE6] px-3.5 py-2 font-mono-tech text-xs uppercase tracking-wider text-[#F2EEE6] transition-colors")
      }
    >
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-[var(--success)]" />
          <span>Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}
