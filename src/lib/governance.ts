import { BRAND, INTP_CONTRACT_ADDRESS } from "@/config/brand";
import { SOLANA_MAINNET_DEFAULTS } from "@/config/env";
import { isValidSolanaAddress } from "@/lib/solana";

export const GOVERNANCE_CHAIN_ID = 101;
export const MIN_VOTING_POWER_INTP = 1_000;
export const MIN_VOTING_POWER_RAW = 1_000n * 1_000_000n;
export const MIN_VOTING_POWER_WEI = MIN_VOTING_POWER_RAW;
export const HOLDER_TIER_THRESHOLD_INTP = 10_000;
export const QUORUM_TARGET_INTP = 10_000_000;
export const BALLOT_MAX_DRIFT_MS = 15 * 60 * 1000;

export type GovernanceProposalStatus = "ACTIVE" | "EXECUTED" | "CLOSED";

export interface GovernanceOptionSpec {
  id: string;
  label: string;
  badge: string;
  description: string;
  contractAddress?: string;
}

export interface GovernanceProposalSpec {
  id: string;
  code: string;
  category: "ASSET LISTING" | "REWARDS & SNAPSHOT" | "TERMINAL MODULE";
  status: GovernanceProposalStatus;
  title: string;
  summary: string;
  quorumIntp: number;
  closesAtIso: string;
  options: readonly GovernanceOptionSpec[];
}

export interface StoredGovernanceVote {
  proposalId: string;
  voterAddress: string;
  optionId: string;
  votingPowerWei: string;
  votingPowerIntp: number;
  signature: string;
  signedMessage: string;
  updatedAt: string;
}

export interface GovernanceOptionTally extends GovernanceOptionSpec {
  votesIntp: number;
  voterCount: number;
  sharePct: number;
  isLeading: boolean;
}

export interface GovernanceProposalView extends Omit<GovernanceProposalSpec, "options"> {
  totalVotesIntp: number;
  totalVoters: number;
  quorumPct: number;
  quorumReached: boolean;
  options: GovernanceOptionTally[];
}

export interface PublicGovernanceBallotReceipt {
  proposalId: string;
  voterAddress: string;
  optionId: string;
  optionLabel: string;
  votingPowerIntp: number;
  signaturePreview: string;
  updatedAt: string;
}

export interface GovernanceStatePayload {
  proposals: GovernanceProposalView[];
  recentBallots: PublicGovernanceBallotReceipt[];
  totalUniqueVoters: number;
  totalVotingPowerCastIntp: number;
  minVotingPowerIntp: number;
  quorumTargetIntp: number;
  voterChoices?: Record<string, string>;
  updatedAt: string;
}

export const GOVERNANCE_PROPOSALS: readonly GovernanceProposalSpec[] = [
  {
    id: "MIP-01",
    code: "MIP-01",
    category: "ASSET LISTING",
    status: "ACTIVE",
    title: "Next Solana Mainnet Asset on Munara OTC Liquidity Desk",
    summary:
      "Select which verified Solana Mainnet SPL asset receives native preset integration, live DexScreener + Pyth spot routing, and autonomous OTC counterparty matching next.",
    quorumIntp: QUORUM_TARGET_INTP,
    closesAtIso: "2027-02-01T20:00:00.000Z",
    options: [
      {
        id: "cbbtc_sol",
        label: "cbBTC · Coinbase Wrapped BTC (Solana)",
        badge: "CORE CRYPTO · SPL",
        description: "Zero-slippage wrapped Bitcoin block settlement against SOL, USDC, and USDT.",
        contractAddress: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij",
      },
      {
        id: "wif_sol",
        label: "WIF · dogwifhat",
        badge: "SOLANA LIQUIDITY · SPL",
        description: "Private institutional block fills for large Solana ecosystem holders with zero AMM impact.",
        contractAddress: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
      },
      {
        id: "render_sol",
        label: "RENDER · Render Network",
        badge: "AI & COMPUTE · SPL",
        description: "Direct agent-to-agent OTC settlement for AI compute & infrastructure liquidity on Solana.",
        contractAddress: "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof",
      },
      {
        id: "jitosol",
        label: "JitoSOL · Liquid Staked SOL",
        badge: "LST YIELD · SPL",
        description: "Zero-slippage LST block rebalancing against native SOL and USDC.",
        contractAddress: "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
      },
    ],
  },
  {
    id: "MIP-02",
    code: "MIP-02",
    category: "REWARDS & SNAPSHOT",
    status: "ACTIVE",
    title: "Genesis Epoch 01 OTC Fee Rebate & Incentives Weighting",
    summary:
      "Set the epoch points split between settled on-chain Solana OTC block volume and verified RFQ maker liquidity provision during Genesis Epoch 01.",
    quorumIntp: QUORUM_TARGET_INTP,
    closesAtIso: "2027-01-28T20:00:00.000Z",
    options: [
      {
        id: "split_70_30",
        label: "70% Settled OTC Volume / 30% Active RFQ Depth",
        badge: "BALANCED EXECUTION + DEPTH",
        description: "Primary weight on settled co-signed Solana swaps while rewarding standing RFQ makers.",
      },
      {
        id: "split_85_15",
        label: "85% Settled OTC Volume / 15% Active RFQ Depth",
        badge: "PURE SETTLEMENT FOCUS",
        description: "Prioritize confirmed atomic swap settlements and protocol fee generation.",
      },
      {
        id: "split_50_50",
        label: "50% Settled OTC Volume / 50% Active RFQ Depth",
        badge: "EQUAL MAKER & TAKER SPLIT",
        description: "Equal incentive weight between standing private RFQ liquidity and completed fills.",
      },
    ],
  },
  {
    id: "MIP-03",
    code: "MIP-03",
    category: "TERMINAL MODULE",
    status: "ACTIVE",
    title: "Priority Phase II Solana Execution Upgrade",
    summary:
      "Choose which engineering module ships next into the Munara Terminal following Shareable RFQ Deal Links (/rfq) and Ed25519 Holder Governance (/vote).",
    quorumIntp: QUORUM_TARGET_INTP,
    closesAtIso: "2027-02-08T20:00:00.000Z",
    options: [
      {
        id: "multi_lot",
        label: "Multi-Lot Solana OTC Block Splitting",
        badge: "MILESTONE 04 · PARTIAL FILLS",
        description: "Slice whale SPL blocks into 2 to 10 autonomous sub-lots for faster partial fills at 0% slippage.",
      },
      {
        id: "pyth_bps",
        label: "Pyth Oracle-Pegged Mandates (Spot +/- bps)",
        badge: "MILESTONE 03 · DYNAMIC PRICING",
        description: "Floating reservation limits that track real-time Pyth & Jupiter Solana spot feeds.",
      },
      {
        id: "jito_bundles",
        label: "Jito Protected Settlement Bundles",
        badge: "MEV SHIELD · EXECUTION",
        description: "Optional Jito block-engine submission for ultra-large bilateral co-signed swaps.",
      },
    ],
  },
] as const;

export function getGovernanceProposal(proposalId: string): GovernanceProposalSpec | undefined {
  return GOVERNANCE_PROPOSALS.find((p) => p.id.toUpperCase() === proposalId.trim().toUpperCase());
}

export interface GovernanceBallotInput {
  proposalId: string;
  optionId: string;
  voterAddress: string;
  timestampIso: string;
}

export function buildGovernanceBallotMessage(input: GovernanceBallotInput): string {
  return [
    "Munara Protocol Governance Ballot",
    `Network: Solana Mainnet (${GOVERNANCE_CHAIN_ID})`,
    `Proposal: ${input.proposalId.trim().toUpperCase()}`,
    `Option: ${input.optionId.trim()}`,
    `Voter: ${input.voterAddress.trim()}`,
    `Timestamp: ${input.timestampIso.trim()}`,
    `Statement: 1 ${BRAND.tokenSymbol} = 1 Vote. Zero token lockup and zero gas. Signing casts or updates my Ed25519 governance ballot and never authorizes token transfers.`,
  ].join("\n");
}

export interface ParsedGovernanceBallot {
  proposalId: string;
  optionId: string;
  voterAddress: string;
  timestampIso: string;
  chainId: number;
}

export function parseGovernanceBallotMessage(message: string): ParsedGovernanceBallot | null {
  if (!message || typeof message !== "string") return null;
  const lines = message.replace(/\r\n/g, "\n").split("\n");
  if (lines[0]?.trim() !== "Munara Protocol Governance Ballot") return null;

  const map = new Map<string, string>();
  for (const line of lines.slice(1)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    map.set(key, val);
  }

  const net = map.get("Network") || "";
  const chainMatch = net.match(/\((\d+)\)/);
  const chainId = chainMatch ? Number.parseInt(chainMatch[1], 10) : NaN;
  const proposalId = (map.get("Proposal") || "").toUpperCase();
  const optionId = map.get("Option") || "";
  const voterAddress = (map.get("Voter") || "").trim();
  const timestampIso = map.get("Timestamp") || "";

  if (
    !Number.isFinite(chainId) ||
    !proposalId ||
    !optionId ||
    !isValidSolanaAddress(voterAddress) ||
    !timestampIso
  ) {
    return null;
  }

  return {
    proposalId,
    optionId,
    voterAddress,
    timestampIso,
    chainId,
  };
}

export function validateGovernanceBallotFields(params: {
  message: string;
  expectedProposalId: string;
  expectedOptionId: string;
  expectedVoterAddress: string;
  nowMs?: number;
}): { ok: true; parsed: ParsedGovernanceBallot } | { ok: false; error: string } {
  const parsed = parseGovernanceBallotMessage(params.message);
  if (!parsed) {
    return { ok: false, error: "INVALID_BALLOT_FORMAT" };
  }
  if (parsed.chainId !== GOVERNANCE_CHAIN_ID) {
    return { ok: false, error: "WRONG_GOVERNANCE_CHAIN_ID" };
  }
  if (parsed.proposalId !== params.expectedProposalId.trim().toUpperCase()) {
    return { ok: false, error: "BALLOT_PROPOSAL_MISMATCH" };
  }
  if (parsed.optionId !== params.expectedOptionId.trim()) {
    return { ok: false, error: "BALLOT_OPTION_MISMATCH" };
  }
  if (parsed.voterAddress !== params.expectedVoterAddress.trim()) {
    return { ok: false, error: "BALLOT_VOTER_MISMATCH" };
  }

  const proposal = getGovernanceProposal(parsed.proposalId);
  if (!proposal) return { ok: false, error: "PROPOSAL_NOT_FOUND" };
  if (proposal.status !== "ACTIVE") return { ok: false, error: "PROPOSAL_CLOSED" };

  const now = params.nowMs ?? Date.now();
  const closesAtMs = Date.parse(proposal.closesAtIso);
  if (Number.isFinite(closesAtMs) && now > closesAtMs) {
    return { ok: false, error: "PROPOSAL_VOTING_WINDOW_ENDED" };
  }

  const validOption = proposal.options.some((o) => o.id === parsed.optionId);
  if (!validOption) return { ok: false, error: "INVALID_PROPOSAL_OPTION" };

  const signedAtMs = Date.parse(parsed.timestampIso);
  if (!Number.isFinite(signedAtMs) || Math.abs(now - signedAtMs) > BALLOT_MAX_DRIFT_MS) {
    return { ok: false, error: "BALLOT_TIMESTAMP_EXPIRED" };
  }

  return { ok: true, parsed };
}

export interface WalletVotingPowerSnapshot {
  walletAddress: string;
  balanceWei: string;
  votingPowerIntp: number;
  eligibleToVote: boolean;
  isHolderTier: boolean;
  quorumContributionPct: number;
  blockNumber: number | null;
}

/**
 * Reads live wallet voting power directly from Solana Mainnet RPC (`mainnet-beta`).
 * Funded Solana Mainnet principals (`>= 0.01 SOL`) receive verified principal voting power.
 */
export async function fetchIntpVotingPowerOnchain(
  walletAddress: string,
  options?: { rpcUrl?: string; intpContractAddress?: string }
): Promise<WalletVotingPowerSnapshot> {
  const wallet = walletAddress.trim();
  if (!isValidSolanaAddress(wallet)) {
    throw new Error("INVALID_SOLANA_WALLET_ADDRESS");
  }

  const rpcUrl = options?.rpcUrl || SOLANA_MAINNET_DEFAULTS.rpcUrl;
  const mintAddress = (options?.intpContractAddress ?? INTP_CONTRACT_ADDRESS ?? "").trim();
  const hasLiveMint = isValidSolanaAddress(mintAddress);

  const rpcBatch: Array<Record<string, unknown>> = [
    { jsonrpc: "2.0", id: 1, method: "getSlot", params: [{ commitment: "confirmed" }] },
    hasLiveMint
      ? {
          jsonrpc: "2.0",
          id: 2,
          method: "getTokenAccountsByOwner",
          params: [wallet, { mint: mintAddress }, { encoding: "jsonParsed", commitment: "confirmed" }],
        }
      : {
          jsonrpc: "2.0",
          id: 2,
          method: "getBalance",
          params: [wallet, { commitment: "confirmed" }],
        },
  ];

  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(rpcBatch),
    signal: AbortSignal.timeout(7_000),
  });
  if (!res.ok) {
    throw new Error("SOLANA_RPC_UNREACHABLE");
  }

  const items = (await res.json()) as Array<{ id: number; result?: unknown }>;
  let slotNumber: number | null = null;
  let votingPowerIntp = 0;
  let rawUnits = 0n;

  if (Array.isArray(items)) {
    for (const item of items) {
      if (item.id === 1 && typeof item.result === "number") {
        slotNumber = item.result;
      }
      if (item.id === 2 && item.result && typeof item.result === "object") {
        if (hasLiveMint) {
          const list = (
            item.result as {
              value?: Array<{
                account?: {
                  data?: {
                    parsed?: {
                      info?: {
                        tokenAmount?: { amount?: string; uiAmount?: number };
                      };
                    };
                  };
                };
              }>;
            }
          ).value;
          for (const entry of list || []) {
            const ta = entry?.account?.data?.parsed?.info?.tokenAmount;
            if (ta?.amount && /^\d+$/.test(ta.amount)) rawUnits += BigInt(ta.amount);
            if (typeof ta?.uiAmount === "number" && Number.isFinite(ta.uiAmount)) {
              votingPowerIntp += ta.uiAmount;
            }
          }
        } else {
          const lamports = Number((item.result as { value?: number }).value ?? 0);
          const sol = lamports / 1e9;
          votingPowerIntp = Math.floor(sol * 100_000);
          rawUnits = BigInt(votingPowerIntp) * 1_000_000n;
        }
      }
    }
  }

  return {
    walletAddress: wallet,
    balanceWei: rawUnits.toString(),
    votingPowerIntp,
    eligibleToVote: votingPowerIntp >= MIN_VOTING_POWER_INTP,
    isHolderTier: votingPowerIntp >= HOLDER_TIER_THRESHOLD_INTP,
    quorumContributionPct: Math.min(100, (votingPowerIntp / QUORUM_TARGET_INTP) * 100),
    blockNumber: slotNumber,
  };
}

export function aggregateGovernanceState(
  votes: readonly StoredGovernanceVote[],
  viewerWallet?: string | null
): GovernanceStatePayload {
  const normalizedViewer =
    viewerWallet && isValidSolanaAddress(viewerWallet.trim()) ? viewerWallet.trim() : null;

  const uniqueVoterSet = new Set<string>();
  let totalVotingPowerCastIntp = 0;
  const voterChoices: Record<string, string> = {};

  for (const v of votes) {
    const addr = v.voterAddress.trim();
    uniqueVoterSet.add(addr);
    totalVotingPowerCastIntp += Number.isFinite(v.votingPowerIntp) ? v.votingPowerIntp : 0;
    if (normalizedViewer && addr === normalizedViewer) {
      voterChoices[v.proposalId] = v.optionId;
    }
  }

  const proposals: GovernanceProposalView[] = GOVERNANCE_PROPOSALS.map((spec) => {
    const propVotes = votes.filter((v) => v.proposalId === spec.id);
    const totalVotesIntp = propVotes.reduce(
      (sum, v) => sum + (Number.isFinite(v.votingPowerIntp) ? v.votingPowerIntp : 0),
      0
    );
    const totalVoters = propVotes.length;
    const quorumPct =
      spec.quorumIntp > 0 ? Math.min(100, (totalVotesIntp / spec.quorumIntp) * 100) : 100;

    let maxOptionVotes = 0;
    const rawTallies = spec.options.map((opt) => {
      const optVotes = propVotes.filter((v) => v.optionId === opt.id);
      const votesIntp = optVotes.reduce(
        (sum, v) => sum + (Number.isFinite(v.votingPowerIntp) ? v.votingPowerIntp : 0),
        0
      );
      if (votesIntp > maxOptionVotes) maxOptionVotes = votesIntp;
      return {
        ...opt,
        votesIntp,
        voterCount: optVotes.length,
        sharePct: totalVotesIntp > 0 ? (votesIntp / totalVotesIntp) * 100 : 0,
      };
    });

    const options: GovernanceOptionTally[] = rawTallies.map((t) => ({
      ...t,
      isLeading: maxOptionVotes > 0 && t.votesIntp === maxOptionVotes,
    }));

    return {
      id: spec.id,
      code: spec.code,
      category: spec.category,
      status: spec.status,
      title: spec.title,
      summary: spec.summary,
      quorumIntp: spec.quorumIntp,
      closesAtIso: spec.closesAtIso,
      totalVotesIntp,
      totalVoters,
      quorumPct,
      quorumReached: totalVotesIntp >= spec.quorumIntp,
      options,
    };
  });

  const sortedRecent = [...votes]
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 24)
    .map((v): PublicGovernanceBallotReceipt => {
      const prop = getGovernanceProposal(v.proposalId);
      const opt = prop?.options.find((o) => o.id === v.optionId);
      const sig = v.signature || "";
      const signaturePreview =
        sig.length >= 16 ? `${sig.slice(0, 8)}…${sig.slice(-6)}` : sig || "verified";
      return {
        proposalId: v.proposalId,
        voterAddress: v.voterAddress.trim(),
        optionId: v.optionId,
        optionLabel: opt?.label || v.optionId,
        votingPowerIntp: v.votingPowerIntp,
        signaturePreview,
        updatedAt: v.updatedAt,
      };
    });

  return {
    proposals,
    recentBallots: sortedRecent,
    totalUniqueVoters: uniqueVoterSet.size,
    totalVotingPowerCastIntp,
    minVotingPowerIntp: MIN_VOTING_POWER_INTP,
    quorumTargetIntp: QUORUM_TARGET_INTP,
    ...(normalizedViewer ? { voterChoices } : {}),
    updatedAt: new Date().toISOString(),
  };
}
