import React from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2, Rss } from "lucide-react";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { BRAND } from "@/config/brand";
import { resolveLiveTokenConfig } from "@/config/token";
import { getMunaraChangelogEntries } from "@/lib/changelog";

export const dynamic = "force-dynamic";

export default function ChangelogPage() {
  const liveToken = resolveLiveTokenConfig();
  const hasRealCa = Boolean(liveToken.ca);
  const entries = getMunaraChangelogEntries(liveToken.ca, liveToken.buyUrl);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--background)] text-[var(--text-primary)]">
      <SiteHeader />
      <main className="flex-1 mx-auto w-full max-w-5xl px-4 py-16 sm:px-6 lg:px-8 space-y-12">
        <header className="border-b border-[var(--border-subtle)] pb-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 border border-[#4D8B84]/50 bg-[#4D8B84]/10 px-3 py-1 font-mono-tech text-[11px] uppercase tracking-[0.2em] text-[#8ED6CE]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#4D8B84]" />
              <span>VERIFIED ENGINEERING RELEASES · SOLANA MAINNET</span>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono-tech">
              <a
                href="/feed.xml"
                className="inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[#C6CBD3] hover:border-[#B08D57] hover:text-[#F2EEE6] transition-colors"
              >
                <Rss className="h-3.5 w-3.5 text-[#B08D57]" />
                <span>Atom Feed (/feed.xml)</span>
              </a>
              <a
                href={BRAND.links.x}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[var(--text-primary)] hover:border-[#C6CBD3] transition-colors"
              >
                <span>@MunaraAgent</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          <h1 className="text-3xl sm:text-5xl font-medium tracking-tight">
            Release Changelog
          </h1>
          <p className="text-base text-[var(--text-secondary)] max-w-3xl leading-relaxed">
            Public release log across the {BRAND.name} autonomous OTC settlement terminal,
            machine-readable OpenAPI 3.1 discovery endpoints
            {hasRealCa
              ? `, and ${liveToken.ticker} infrastructure`
              : ", and non-custodial settlement infrastructure"}{" "}
            on Solana Mainnet (`mainnet-beta`).
          </p>

          {hasRealCa && (
            <div className="border border-[#B08D57]/35 bg-[#11141A] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1">
                <div className="font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[#B08D57]">
                  {liveToken.ticker} PROTOCOL TOKEN MINT (SOLANA MAINNET)
                </div>
                <code className="block font-mono-tech text-xs text-[#F2EEE6] select-all break-all">
                  {liveToken.ca}
                </code>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <a
                  href={liveToken.buyUrl}
                  target="_blank"
                  rel="noopener"
                  className="bg-[#B08D57] hover:bg-[#C39E64] px-4 py-2 font-mono-tech text-[11px] font-semibold uppercase tracking-[0.18em] text-[#0A0B0F]"
                >
                  {liveToken.buyLabel} ↗
                </a>
                <a
                  href={liveToken.explorerUrl}
                  target="_blank"
                  rel="noopener"
                  className="border border-[var(--border)] bg-[var(--surface)] px-4 py-2 font-mono-tech text-[11px] uppercase tracking-[0.18em] text-[#C6CBD3] hover:text-[#F2EEE6]"
                >
                  Solscan ↗
                </a>
              </div>
            </div>
          )}
        </header>

        <div className="space-y-8">
          {entries.map((entry) => (
            <article
              key={entry.id}
              className="term-card border border-[var(--border)] p-6 sm:p-8 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                <div className="flex items-center gap-3 font-mono-tech text-xs">
                  <span className="border border-[#B08D57]/45 bg-[#B08D57]/12 px-2.5 py-0.5 text-[#E2BE84] uppercase tracking-wider">
                    {entry.category}
                  </span>
                  <span className="text-[#F2EEE6] font-semibold">{entry.version}</span>
                </div>
                <time
                  dateTime={entry.publishedAt}
                  className="font-mono-tech text-xs text-[var(--text-muted)]"
                >
                  {entry.displayDate} UTC
                </time>
              </div>

              <div className="space-y-3">
                <h2 className="text-xl sm:text-2xl font-medium text-[#F2EEE6]">
                  <a
                    href={entry.primaryUrl}
                    target={entry.primaryUrl.startsWith("http") ? "_blank" : undefined}
                    rel={entry.primaryUrl.startsWith("http") ? "noopener noreferrer" : undefined}
                    className="hover:text-[#E2BE84] transition-colors"
                  >
                    {entry.title}
                  </a>
                </h2>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                  {entry.summary}
                </p>
              </div>

              <ul className="list-disc pl-5 space-y-2 text-sm text-[var(--text-secondary)] leading-relaxed">
                {entry.highlights.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>

              <div className="pt-2 flex flex-wrap items-center gap-3 font-mono-tech text-xs">
                {entry.links.map((lnk) => (
                  <a
                    key={lnk.href + lnk.label}
                    href={lnk.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 border border-[var(--border)] bg-[#0C0F15] px-3 py-1.5 text-[#C6CBD3] hover:border-[#B08D57] hover:text-[#F2EEE6] transition-colors"
                  >
                    <span>{lnk.label}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                ))}
              </div>
            </article>
          ))}
        </div>

        <section className="border-t border-[var(--border-subtle)] pt-8 flex flex-wrap items-center justify-between gap-4 text-xs font-mono-tech text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/docs" className="text-[#C6CBD3] hover:text-[#F2EEE6] hover:underline">
              Protocol Docs (/docs)
            </Link>
            <a href="/openapi.json" className="text-[#C6CBD3] hover:text-[#F2EEE6] hover:underline">
              OpenAPI 3.1 (/openapi.json)
            </a>
            <a href="/llms.txt" className="text-[#C6CBD3] hover:text-[#F2EEE6] hover:underline">
              LLM Discovery (/llms.txt)
            </a>
          </div>
          <div>Munara · Solana Mainnet</div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
