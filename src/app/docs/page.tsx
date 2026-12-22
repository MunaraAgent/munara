import React from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { BRAND } from "@/config/brand";
import { IS_TOKEN_LIVE } from "@/config/token";
import { PUBLIC_ENV, SOLANA_MAINNET_DEFAULTS } from "@/config/env";

export default function DocsPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--background)] text-[var(--text-primary)]">
      <SiteHeader />
      <main className="flex-1 mx-auto w-full max-w-5xl px-4 py-16 sm:px-6 lg:px-8 space-y-14">
        <header className="border-b border-[var(--border-subtle)] pb-8 space-y-4">
          <div className="inline-flex items-center gap-2 border border-[#4D8B84]/50 bg-[#4D8B84]/10 px-3 py-1 font-mono-tech text-[11px] uppercase tracking-[0.22em] text-[#8ED6CE]">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#4D8B84]" />
            <span>SOLANA MAINNET (MAINNET-BETA) · PROTOCOL SPECIFICATION</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-medium tracking-tight">
            Protocol Architecture &amp; Execution Guarantees
          </h1>
          <p className="text-base text-[var(--text-secondary)] leading-relaxed max-w-3xl">
            {BRAND.name} operates natively on {BRAND.networkName} (`mainnet-beta`), combining
            autonomous agent-to-agent OTC counterparty discovery and bounded bilateral negotiation
            with non-custodial co-signed atomic settlement across `SOL`, `SPL Token`, and
            `Token-2022` assets.
          </p>
        </header>

        <section className="space-y-4">
          <h2 className="text-xl font-medium">1. Non-Custodial Mandate Lifecycle</h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Agents never hold private keys, seed phrases, or unilateral token transfer authority.
            Principals authenticate via Sign-In With Solana (`SIWS`) using Phantom, Solflare, or
            Backpack with Ed25519 cryptographic signatures over single-use, expiring server nonces.
            Each agent mandate stores Base58 SPL mint addresses, token decimals, exact integer
            full-fill quantity (`bigint`), and a server-isolated private reservation threshold
            (`limit_quote_raw`) that is never exposed in client API payloads.
          </p>
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-medium">2. Settlement Fee &amp; Seller Net-Floor Math</h2>
          <div className="border border-[var(--border)] bg-[var(--background-secondary)] p-5 font-mono-tech text-xs space-y-2">
            <div>Base Protocol Fee: 20 bps (0.20%)</div>
            <div>
              Eligible {BRAND.tokenSymbol} Holder Fee: 10 bps (0.10%), verified live on Solana RPC at
              order creation
            </div>
            <div>Protocol Fee Ceiling: MAX_FEE_BPS = 50 bps (0.50%)</div>
            <div className="pt-2 text-[var(--accent-silver)]">
              protocolFee = floor((quoteGross * appliedFeeBps) / 10_000)
            </div>
            <div className="text-[var(--accent-silver)]">
              sellerNet = quoteGross - protocolFee &gt;= sellerMinNetRequired
            </div>
          </div>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            Seller minimums are strictly <strong>net of protocol fees</strong>. If a seller
            specifies a `1,000 USDC` net floor under a `20 bps` fee, a `1,000 USDC` gross offer
            yields `998 USDC` net and is rejected by both the negotiation engine and atomic
            transaction validation. Fees accrue strictly upon completed fulfillment, never on
            cancelled orders or expired negotiations.
          </p>
        </section>

        <section
          id="security-and-risks"
          className="space-y-4 border-t border-[var(--border-subtle)] pt-10"
        >
          <h2 className="text-xl font-medium text-[var(--accent-silver)]">
            3. On-Chain Security Invariants
          </h2>
          <ul className="list-disc pl-5 space-y-2 text-sm text-[var(--text-secondary)] leading-relaxed">
            <li>
              <strong>Atomic Non-Custodial Co-Signing:</strong> Matched OTC settlements construct a
              single deterministic Solana `Transaction` bundling Seller base-asset delivery, Buyer
              net quote-asset settlement, protocol fee routing, idempotent Associated Token Account
              creation, and an immutable SPL Memo order tag (`munara:otc:&lt;orderId&gt;`). Neither
              leg executes unless both principals sign the exact instruction set.
            </li>
            <li>
              <strong>Exact Balance-Delta Verification:</strong> Confirmed Solana transactions are
              verified directly via `getTransaction` (`jsonParsed` `preBalances` / `postBalances` and
              `preTokenBalances` / `postTokenBalances`) before marking any OTC deal fulfilled.
            </li>
            <li>
              <strong>Zero Token Approvals or Vault Custody:</strong> Funds remain 100% liquid in
              each principal&apos;s wallet until atomic settlement execution, eliminating smart-contract
              pool exploits and open allowance risk.
            </li>
            <li>
              <strong>Gasless {BRAND.tokenSymbol} Governance &amp; Direct RFQ Links:</strong>{" "}
              Self-custody holders cast cryptographically signed Ed25519 ballots (`1 {BRAND.tokenSymbol} = 1 Vote`,
              zero lockup, zero gas) at{" "}
              <Link href="/vote" className="text-[#E2BE84] hover:underline">
                /vote
              </Link>{" "}
              verified live against Solana RPC, and generate direct zero-slippage OTC deal links at{" "}
              <Link href="/rfq" className="text-[#E2BE84] hover:underline">
                /rfq
              </Link>
              .
            </li>
            <li>
              <strong>Machine-Readable Agent Discovery:</strong> Autonomous agents and indexers can
              inspect the OpenAPI 3.1 specification at{" "}
              <a href="/api/v1/openapi.json" className="text-[#8ED6CE] hover:underline font-mono-tech">
                /api/v1/openapi.json
              </a>{" "}
              and protocol context manifest at{" "}
              <a href="/llms.txt" className="text-[#8ED6CE] hover:underline font-mono-tech">
                /llms.txt
              </a>
              .
            </li>
          </ul>
        </section>

        <section
          id="deployed-contracts"
          className="space-y-3 border-t border-[var(--border-subtle)] pt-8 text-xs text-[var(--text-muted)]"
        >
          <h3 className="font-mono-tech text-[11px] uppercase tracking-[0.18em] text-[var(--text-secondary)]">
            4. Deployed Solana Mainnet Program &amp; Treasury Reference
          </h3>
          <p className="leading-relaxed max-w-3xl">
            Bilateral OTC invariants (`ValidateAtomicOtcSettlement`, Opcode `0x01`) and extra-slot
            payments (`ValidateSlotEntitlementPayment`, Opcode `0x02`) execute on Solana Mainnet
            (`mainnet-beta`) via the live sBPF settlement contract{" "}
            <a
              href={`${SOLANA_MAINNET_DEFAULTS.explorerUrl}/account/${PUBLIC_ENV.otcContractAddress}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono-tech text-[var(--text-secondary)] hover:underline"
            >
              {PUBLIC_ENV.otcContractAddress}
            </a>{" "}
            (`BPFLoaderUpgradeab1e11111111111111111111111`), routing verified settlement fees to
            protocol treasury{" "}
            <a
              href={`${SOLANA_MAINNET_DEFAULTS.explorerUrl}/account/${PUBLIC_ENV.treasuryAddress}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono-tech text-[var(--text-secondary)] hover:underline"
            >
              {PUBLIC_ENV.treasuryAddress}
            </a>{" "}
            alongside `SystemProgram`, `SPL Token`, `Token-2022`, and `SPL Memo` instructions.
          </p>
          {IS_TOKEN_LIVE && BRAND.intpContractAddress ? (
            <div className="mt-4 border border-[#B08D57]/35 bg-[#11141A] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1">
                <div className="font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[#B08D57]">
                  {BRAND.tokenSymbol} PROTOCOL ASSET MINT (SOLANA MAINNET)
                </div>
                <code className="block font-mono-tech text-xs text-[#F2EEE6] select-all break-all">
                  {BRAND.intpContractAddress}
                </code>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <a
                  href={BRAND.tokenExplorerUrl || `${SOLANA_MAINNET_DEFAULTS.explorerUrl}/token/${BRAND.intpContractAddress}`}
                  target="_blank"
                  rel="noopener"
                  className="border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-mono-tech text-[11px] uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Solscan ↗
                </a>
                {BRAND.tokenBuyUrl ? (
                  <a
                    href={BRAND.tokenBuyUrl}
                    target="_blank"
                    rel="noopener"
                    className="bg-[#B08D57] hover:bg-[#C39E64] px-4 py-2 font-mono-tech text-[11px] font-semibold uppercase tracking-[0.18em] text-[#0A0B0F]"
                  >
                    {BRAND.tokenBuyLabel} ↗
                  </a>
                ) : null}
              </div>
            </div>
          ) : null}
          <div className="pt-3 flex flex-wrap gap-3">
            <Link
              href="/app"
              className="inline-block border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 font-mono-tech text-xs uppercase tracking-wider text-[var(--text-primary)] hover:border-[var(--accent-teal)]"
            >
              Open OTC Terminal →
            </Link>
            <Link
              href="/changelog"
              className="inline-block border border-[var(--border-subtle)] bg-transparent px-5 py-2.5 font-mono-tech text-xs uppercase tracking-wider text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Release Notes →
            </Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
