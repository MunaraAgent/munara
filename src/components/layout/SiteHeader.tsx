"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { BRAND } from "@/config/brand";
import { CopyContractButton } from "@/components/brand/CopyContractButton";
import { MunaraLogo } from "@/components/brand/MunaraLogo";
import { shortenAddress } from "@/lib/tokens";
import { useMunaraAuth } from "@/providers/Web3AndAuthProvider";

export function XIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function GitHubIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const { authenticated, user, setWalletModalOpen } = useMunaraAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const tokenMint = BRAND.intpContractAddress;

  const navItems = [
    { label: "Protocol", href: "/#protocol" },
    { label: "RFQ Links", href: "/rfq" },
    { label: "Vote", href: "/vote" },
    { label: "Rewards", href: "/rewards" },
    { label: "Documentation", href: "/docs" },
    { label: "Terminal", href: "/app" },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#07080B]/88 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6 sm:px-10 lg:px-12">
        <Link href="/" className="flex items-center" aria-label="Munara Home">
          <MunaraLogo variant="header" />
        </Link>

        <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
          {navItems.map((item) => {
            const isActive =
              item.href === "/docs"
                ? pathname.startsWith("/docs")
                : item.href === "/rfq"
                ? pathname.startsWith("/rfq")
                : item.href === "/vote"
                ? pathname.startsWith("/vote")
                : item.href === "/rewards"
                ? pathname.startsWith("/rewards")
                : item.href === "/app"
                ? pathname.startsWith("/app")
                : false;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`font-mono-tech text-[11px] uppercase tracking-[0.2em] transition-colors inline-flex items-center gap-1 ${
                  isActive
                    ? "text-[var(--text-primary)] border-b border-[var(--accent-silver)] pb-0.5"
                    : item.label === "Terminal"
                    ? "text-[var(--text-primary)] hover:text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{item.label}</span>
                {item.label === "Terminal" && (
                  <ArrowUpRight className="h-3 w-3 text-[var(--accent-teal)]" />
                )}
              </Link>
            );
          })}
        </nav>

        <div className="hidden md:flex items-center gap-3">
          {tokenMint && (
            <div className="hidden xl:flex items-center gap-2 border border-[#B08D57]/40 bg-[#0D1016] px-2.5 py-1">
              <span className="font-mono-tech text-[10px] tracking-[0.14em] text-[#B08D57]">
                {BRAND.tokenSymbol}
              </span>
              <code className="font-mono-tech text-[10px] text-[#F2EEE6]">
                {shortenAddress(tokenMint, 4)}
              </code>
              <CopyContractButton address={tokenMint} compact label="Copy" />
            </div>
          )}

          <button
            type="button"
            onClick={() => setWalletModalOpen(true)}
            className="border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 font-mono-tech text-xs tracking-wider text-[var(--text-primary)] hover:border-[var(--accent-silver)] transition-colors flex items-center gap-2"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                authenticated ? "bg-[var(--accent-teal)]" : "bg-[var(--text-muted)]"
              }`}
            />
            {authenticated && user ? shortenAddress(user.walletAddress, 4) : "Connect Wallet"}
          </button>

          <div className="flex items-center gap-1.5 border-l border-[var(--border-subtle)] pl-3">
            <a
              href={BRAND.links.x}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Munara on X (Twitter)"
              className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
            >
              <XIcon className="h-3.5 w-3.5" />
            </a>
            <a
              href={BRAND.links.github}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Munara GitHub Repository"
              className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
            >
              <GitHubIcon className="h-4 w-4" />
            </a>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          className="md:hidden p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-[var(--border-subtle)] bg-[var(--background-secondary)] px-4 py-5 space-y-4">
          <nav className="flex flex-col space-y-3" aria-label="Mobile navigation">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="py-1.5 font-mono-tech text-xs uppercase tracking-[0.2em] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                setWalletModalOpen(true);
              }}
              className="flex-1 border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-mono-tech text-xs uppercase tracking-wider text-[var(--text-primary)]"
            >
              {authenticated && user ? shortenAddress(user.walletAddress, 4) : "Connect Wallet"}
            </button>
            <a
              href={BRAND.links.x}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Munara on X (Twitter)"
              className="border border-[var(--border-subtle)] p-2.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <XIcon className="h-4 w-4" />
            </a>
            <a
              href={BRAND.links.github}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Munara GitHub Repository"
              className="border border-[var(--border-subtle)] p-2.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <GitHubIcon className="h-4 w-4" />
            </a>
          </div>
        </div>
      )}
    </header>
  );
}
