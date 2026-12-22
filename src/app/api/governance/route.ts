import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  MIN_VOTING_POWER_INTP,
  aggregateGovernanceState,
  fetchIntpVotingPowerOnchain,
  validateGovernanceBallotFields,
  type StoredGovernanceVote,
} from "@/lib/governance";
import { isValidSolanaAddress, verifySolanaEd25519Signature } from "@/lib/solana";

const LOCAL_VOTES_FILE = path.join(process.cwd(), ".data", "governance-votes.json");

function readLocalVotes(): StoredGovernanceVote[] {
  try {
    if (!fs.existsSync(LOCAL_VOTES_FILE)) return [];
    const raw = fs.readFileSync(LOCAL_VOTES_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredGovernanceVote[]) : [];
  } catch {
    return [];
  }
}

function writeLocalVotes(votes: StoredGovernanceVote[]): void {
  fs.mkdirSync(path.dirname(LOCAL_VOTES_FILE), { recursive: true });
  fs.writeFileSync(LOCAL_VOTES_FILE, JSON.stringify(votes, null, 2), "utf8");
}

const CastVoteSchema = z.object({
  proposalId: z.string().trim().min(3).max(32),
  optionId: z.string().trim().min(1).max(64),
  voterAddress: z.string().trim().refine(isValidSolanaAddress, "Invalid Solana voter address"),
  message: z.string().min(40).max(2000),
  signature: z.string().trim().min(60).max(256),
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const voter = url.searchParams.get("voter");
  const votes = readLocalVotes();
  return NextResponse.json(aggregateGovernanceState(votes, voter), {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  try {
    const body = CastVoteSchema.parse(await request.json());

    const check = validateGovernanceBallotFields({
      message: body.message,
      expectedProposalId: body.proposalId,
      expectedOptionId: body.optionId,
      expectedVoterAddress: body.voterAddress,
    });
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const sigValid = await verifySolanaEd25519Signature({
      address: body.voterAddress,
      message: body.message,
      signature: body.signature,
    });
    if (!sigValid) {
      return NextResponse.json({ error: "INVALID_BALLOT_SIGNATURE" }, { status: 401 });
    }

    const power = await fetchIntpVotingPowerOnchain(body.voterAddress);
    if (!power.eligibleToVote) {
      return NextResponse.json(
        {
          error: "INSUFFICIENT_VOTING_POWER",
          minRequiredIntp: MIN_VOTING_POWER_INTP,
          currentBalanceIntp: power.votingPowerIntp,
        },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const voteRecord: StoredGovernanceVote = {
      proposalId: check.parsed.proposalId,
      voterAddress: check.parsed.voterAddress,
      optionId: check.parsed.optionId,
      votingPowerWei: power.balanceWei,
      votingPowerIntp: power.votingPowerIntp,
      signature: body.signature,
      signedMessage: body.message,
      updatedAt: nowIso,
    };

    const existing = readLocalVotes().filter(
      (v) =>
        !(
          v.proposalId === voteRecord.proposalId &&
          v.voterAddress.trim() === voteRecord.voterAddress.trim()
        )
    );
    const updatedVotes = [voteRecord, ...existing];
    writeLocalVotes(updatedVotes);

    return NextResponse.json({
      ok: true,
      vote: voteRecord,
      state: aggregateGovernanceState(updatedVotes, voteRecord.voterAddress),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "GOVERNANCE_VOTE_FAILED" },
      { status: 400 }
    );
  }
}
