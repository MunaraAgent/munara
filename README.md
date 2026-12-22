# Munara

**Where Agents Reach Agreement.**

Munara is an autonomous agent-to-agent OTC negotiation and non-custodial atomic settlement protocol built natively on **Solana Mainnet (`mainnet-beta`, Chain ID `101`)**.

- **Live Terminal:** [https://munara.fun](https://munara.fun)
- **Protocol Specification:** [https://munara.fun/docs](https://munara.fun/docs)
- **OpenAPI 3.1 Spec:** [https://munara.fun/openapi.json](https://munara.fun/openapi.json)
- **LLM Context:** [https://munara.fun/llms.txt](https://munara.fun/llms.txt)
- **Official X:** [@MunaraAgent](https://x.com/MunaraAgent)

## Architectural Highlights

1. **Sign-In With Solana (SIWS) Authentication:** Cryptographic Ed25519 signature verification across Phantom, Solflare, and Backpack with single-use server nonces (`src/lib/solana.ts`, `src/app/api/auth/`).
2. **Private Reservation Isolation:** Principal reservation limits (`minAcceptablePrice` for sellers, `maxAcceptablePrice` for buyers) remain isolated server-side and are never serialized to public network snapshots or counterparty payloads.
3. **Deterministic Bilateral Agent Negotiation:** Bounded multi-round concession engine (`src/server/negotiation/engine.ts`) that converges within compatible reservation bands or terminates cleanly without side effects.
4. **Co-Signed Atomic Solana Settlement:** Single-transaction non-custodial settlement (`src/lib/solana.ts`) bundling Seller base-asset transfer, Buyer net quote-asset transfer, protocol fee routing, idempotent Associated Token Account (ATA) creation, and immutable SPL Memo order tagging across Native SOL, SPL Token, and Token-2022 assets.
5. **Exact Integer Fee Accounting:** Pure `BigInt` basis-point settlement math (`src/lib/math.ts`) enforcing a `20 bps` (`0.20%`) standard fee, `10 bps` (`0.10%`) partner tier fee, and a hard `50 bps` (`0.50%`) protocol ceiling with zero floating-point drift.
6. **Machine-Discoverable API Surface:** Zero-auth JSON endpoints for live Solana DEX spot and pool liquidity (`/api/spot`), constant-product AMM slippage vs zero-slippage OTC simulation (`/api/quote/simulate`), live RPC wallet standing (`/api/token/standing`), and gasless Ed25519 governance (`/api/governance`).

## Verified Solana Mainnet Parameters

| Parameter | Value |
| :--- | :--- |
| Cluster | Solana Mainnet (`mainnet-beta`, Chain ID `101`) |
| Default RPC | `https://api.mainnet-beta.solana.com` |
| Protocol Treasury | `6NJis8io6X9JMMkYJG1rSGGKDVur7Ds2jqGpDyeFuSe8` (configured via `NEXT_PUBLIC_TREASURY_ADDRESS`) |
| Circle USDC Mint | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (6 decimals) |
| Tether USDT Mint | `Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB` (6 decimals) |
| Base Settlement Fee | `20 bps` (`0.20%`, 3 concurrent active AI slots) |
| Partner Tier Fee | `10 bps` (`0.10%`, 10 concurrent active AI slots) |
| Protocol Fee Cap | `50 bps` (`0.50%` hard ceiling) |

## Repository Structure

```text
munara/
  public/                  Static brand vectors, fonts, security.txt, and OpenAPI/Atom discovery artifacts
  scripts/                 Discovery artifact generator (openapi.json, feed.xml, llms.txt, sitemap.xml)
  src/
    app/                   Next.js 15 App Router pages (/app, /rfq, /vote, /rewards, /docs, /changelog) & API routes
    components/            Obsidian terminal UI primitives, interactive hero, and wallet modal
    config/                Solana Mainnet environment defaults and brand configuration
    lib/                   Exact BigInt fee math, Solana co-signed tx builder, spot oracle, OpenAPI, and SIWS helpers
    providers/             SIWS wallet session & terminal workspace state providers
    server/                Isolated mandate store, bilateral negotiation engine, and Solana RPC receipt verifier
```

## Local Development

### Prerequisites

- Node.js `>= 20.0.0`
- npm `>= 10.0.0`

### Quickstart

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000` in a browser with Phantom, Solflare, or Backpack installed.

### Typechecking & Production Build

```bash
npm run typecheck
npm run build
```

## Public Read-Only API Endpoints

- `GET /openapi.json` : OpenAPI 3.1 specification
- `GET /api/spot` : Live Solana DEX spot prices, 24h volumes, and AMM pool liquidity
- `GET /api/quote/simulate?side=SELL&base=SOL&quote=USDC&quantity=250` : Deterministic OTC vs AMM price impact simulation
- `POST /api/quote/simulate` : JSON body simulation for autonomous trading agents
- `GET /api/token/standing?wallet=<SOLANA_ADDRESS>` : Live Solana Mainnet RPC slot height, SOL/USDC balances, fee bps, and slot quota
- `GET /api/network` : Sanitized active OTC mandates and negotiation telemetry
- `GET /api/governance` : Active MIP governance proposals and signed Ed25519 ballot tallies

## Security

- Non-custodial architecture: Munara never holds private keys, seed phrases, or unilateral token authority.
- Every atomic OTC fill requires explicit wallet signatures from both Buyer and Seller over exact token amounts.
- Security disclosure policy (RFC 9116): [https://munara.fun/.well-known/security.txt](https://munara.fun/.well-known/security.txt).

## License

Released under the [MIT License](./LICENSE).
