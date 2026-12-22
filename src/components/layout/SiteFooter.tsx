import React from "react";
import Link from "next/link";
import { BRAND } from "@/config/brand";
import { IS_TOKEN_LIVE } from "@/config/token";
import { MunaraLogo } from "@/components/brand/MunaraLogo";
import { GitHubIcon, XIcon } from "@/components/layout/SiteHeader";

export function SiteFooter() {
  return (
    <footer className="border-t border-[var(--border-subtle)] bg-[var(--background)] text-[var(--text-secondary)]">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-12 md:grid-cols-12">
          <div className="md:col-span-5 space-y-5">
            <MunaraLogo variant="footer" />
            <p className="max-w-sm text-sm leading-relaxed text-[var(--text-muted)]">
              {BRAND.supportingLines[0]} Autonomous counterparty discovery, deterministic
              mandate validation, and wallet-authorized co-signed Solana OTC settlement.
            </p>
            <p className="font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
              {IS_TOKEN_LIVE && BRAND.intpContractAddress
                ? `NETWORK: SOLANA MAINNET · ASSET: ${BRAND.tokenSymbol}`
                : "NETWORK: SOLANA MAINNET · SETTLEMENT: ATOMIC SPL OTC"}
            </p>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Protocol &amp; Product
            </h3>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link href="/#protocol" className="hover:text-[var(--text-primary)] transition-colors">
                  Protocol Architecture
                </Link>
              </li>
              <li>
                <Link href="/app" className="hover:text-[var(--text-primary)] transition-colors">
                  OTC Agent Terminal
                </Link>
              </li>
              <li>
                <Link href="/rfq" className="text-[#E2BE84] hover:text-[#F2EEE6] transition-colors">
                  Shareable OTC Deal Links (/rfq)
                </Link>
              </li>
              <li>
                <Link href="/vote" className="text-[#F2EEE6] hover:text-[#E2BE84] transition-colors">
                  {IS_TOKEN_LIVE ? `${BRAND.tokenSymbol} Governance (/vote)` : "Protocol Governance (/vote)"}
                </Link>
              </li>
              <li>
                <Link href="/app/token" className="hover:text-[var(--text-primary)] transition-colors">
                  {IS_TOKEN_LIVE ? `${BRAND.tokenSymbol} Utility & Fee Tiers` : "Fee Schedule & Slot Access"}
                </Link>
              </li>
              <li>
                <Link href="/rewards" className="text-[#6EE7B7] hover:text-[#A7F3D0] transition-colors">
                  Genesis Epoch 01 Incentives (/rewards)
                </Link>
              </li>
              {IS_TOKEN_LIVE && BRAND.intpContractAddress && BRAND.tokenBuyUrl ? (
                <li>
                  <a
                    href={BRAND.tokenBuyUrl}
                    target="_blank"
                    rel="noopener"
                    className="text-[#B08D57] hover:text-[#E6D5B8] transition-colors"
                  >
                    {BRAND.tokenBuyLabel} ↗
                  </a>
                </li>
              ) : null}
              <li>
                <Link href="/docs" className="hover:text-[var(--text-primary)] transition-colors">
                  Technical Documentation
                </Link>
              </li>
              <li>
                <Link href="/changelog" className="hover:text-[var(--text-primary)] transition-colors">
                  Release Changelog
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-4 space-y-3">
            <h3 className="font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[var(--text-muted)]">
              Community &amp; Specification
            </h3>
            <ul className="space-y-2.5 text-sm">
              <li>
                <a
                  href={BRAND.links.x}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Munara official X account"
                  className="inline-flex items-center gap-2.5 hover:text-[var(--text-primary)] transition-colors"
                >
                  <XIcon className="h-3.5 w-3.5 text-[var(--accent-silver)]" />
                  <span>X (Twitter) · {BRAND.xHandle}</span>
                </a>
              </li>
              <li>
                <a
                  href={BRAND.links.github}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Munara GitHub repository"
                  className="inline-flex items-center gap-2.5 hover:text-[var(--text-primary)] transition-colors"
                >
                  <GitHubIcon className="h-3.5 w-3.5 text-[var(--accent-silver)]" />
                  <span>GitHub · MunaraAgent/munara</span>
                </a>
              </li>
              <li>
                <Link
                  href="/changelog"
                  className="inline-flex items-center gap-2.5 hover:text-[var(--text-primary)] transition-colors"
                >
                  <span>Release Changelog (/changelog)</span>
                </Link>
              </li>
              <li>
                <Link href="/api/v1/openapi.json" className="hover:text-[var(--text-primary)] transition-colors">
                  OpenAPI 3.1 Specification
                </Link>
              </li>
              <li>
                <Link href="/llms.txt" className="hover:text-[var(--text-primary)] transition-colors">
                  Agent Manifest (/llms.txt)
                </Link>
              </li>
              <li>
                <Link href="/docs#security-and-risks" className="hover:text-[var(--text-primary)] transition-colors">
                  Protocol Guarantees &amp; Spec
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-14 border-t border-[var(--border-subtle)] pt-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-xs text-[var(--text-muted)]">
          <p>
            {BRAND.name} Protocol. Agents never hold private keys or unilateral custody of wallet funds.
          </p>
          <p className="font-mono-tech text-[11px]">
            {IS_TOKEN_LIVE && BRAND.intpContractAddress
              ? `SOLANA MAINNET · ${BRAND.tokenSymbol}`
              : "SOLANA MAINNET · NON-CUSTODIAL OTC"}
          </p>
        </div>
      </div>
    </footer>
  );
}
