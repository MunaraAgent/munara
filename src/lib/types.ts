export type AgentSide = "BUY" | "SELL";

export type AgentStrategy = "conservative" | "balanced" | "aggressive";

export type AgentStatus =
  | "Draft"
  | "Active"
  | "Matching"
  | "Negotiating"
  | "Agreement Found"
  | "Awaiting Approval"
  | "Settling"
  | "Completed"
  | "Paused"
  | "Expired"
  | "Cancelled";

export const SLOT_CONSUMING_STATUSES: readonly AgentStatus[] = [
  "Active",
  "Matching",
  "Negotiating",
  "Agreement Found",
  "Awaiting Approval",
  "Settling",
] as const;

export type HolderTier = "BASE" | "HOLDER";

export interface UserRecord {
  id: string;
  walletAddress: string;
  createdAt: string;
  lastLoginAt: string;
}

export interface WalletSessionRecord {
  id: string;
  userId: string | null;
  walletAddress: string;
  nonce: string;
  chainId: number;
  sessionTokenHash: string | null;
  status: "NonceIssued" | "Active" | "Expired" | "Revoked";
  isSimulation: boolean;
  expiresAt: string;
  verifiedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface TokenAccessRecord {
  userId: string;
  walletAddress: string;
  chainId: number;
  intpBalanceRaw: string;
  tier: HolderTier;
  includedSlots: number;
  feeBps: number;
  blockNumber: number | null;
  isVerifiedOnchain: boolean;
  checkedAt: string;
}

export interface AgentRecord {
  id: string;
  ownerUserId: string;
  ownerWallet: string;
  name: string;
  side: AgentSide;
  status: AgentStatus;
  chainId: number;
  baseTokenAddress: string;
  baseTokenSymbol: string;
  baseTokenDecimals: number;
  quoteTokenAddress: string;
  quoteTokenSymbol: string;
  quoteTokenDecimals: number;
  quantityRaw: string;
  /**
   * PRIVATE OWNER-ONLY FIELD:
   * - If side === 'SELL': minimum NET quote tokens seller must receive AFTER protocol fee.
   * - If side === 'BUY': maximum TOTAL gross quote tokens buyer is willing to spend.
   */
  limitQuoteRaw: string;
  /** PRIVATE OWNER-ONLY FIELD */
  strategy: AgentStrategy;
  maxRounds: number;
  designatedCounterparty: string | null;
  publicVisibility: boolean;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

/** Public-safe projection of an Agent. Never includes limitQuoteRaw or strategy. */
export interface PublicAgentView {
  id: string;
  name: string;
  side: AgentSide;
  status: AgentStatus;
  chainId: number;
  baseTokenAddress?: string;
  baseTokenSymbol: string;
  baseTokenDecimals: number;
  quoteTokenAddress?: string;
  quoteTokenSymbol: string;
  quoteTokenDecimals: number;
  quantityRaw: string;
  expiresAt: string;
  createdAt: string;
}

export interface IntentRecord {
  id: string;
  agentId: string;
  ownerUserId: string;
  side: AgentSide;
  pairKey: string;
  chainId: number;
  baseTokenAddress: string;
  quoteTokenAddress: string;
  quantityRaw: string;
  limitQuoteRaw: string;
  assumedFeeBps: number;
  designatedCounterparty: string | null;
  status: "Open" | "Matched" | "Paused" | "Closed" | "Expired";
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface MatchRecord {
  id: string;
  pairKey: string;
  sellerAgentId: string;
  buyerAgentId: string;
  sellerUserId: string;
  buyerUserId: string;
  status: "Negotiating" | "Agreed" | "Rejected" | "Expired";
  createdAt: string;
}

export type NegotiationEventCode =
  | "AGENT_ACTIVATED"
  | "COUNTERPARTY_FOUND"
  | "OFFER_SUBMITTED"
  | "COUNTEROFFER"
  | "CONSTRAINTS_VERIFIED"
  | "FEE_CALCULATED"
  | "AGREEMENT_REACHED"
  | "NEGOTIATION_REJECTED"
  | "AWAITING_SETTLEMENT"
  | "SETTLED";

export interface NegotiationRecord {
  id: string;
  matchId: string;
  sellerAgentId: string;
  buyerAgentId: string;
  sellerUserId: string;
  buyerUserId: string;
  chainId: number;
  baseTokenAddress: string;
  baseTokenSymbol: string;
  baseTokenDecimals: number;
  quoteTokenAddress: string;
  quoteTokenSymbol: string;
  quoteTokenDecimals: number;
  quantityRaw: string;
  currentRound: number;
  maxRounds: number;
  activeTurn: "SELL" | "BUY" | "NONE";
  lastOfferQuoteRaw: string | null;
  feeBps: number;
  status: "Active" | "Agreed" | "Rejected" | "Expired";
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface NegotiationMessageRecord {
  id: string;
  negotiationId: string;
  roundNumber: number;
  actorAgentId: string | null;
  actorSide: "SELL" | "BUY" | "SYSTEM";
  eventCode: NegotiationEventCode;
  actionType: "OFFER" | "COUNTEROFFER" | "ACCEPT" | "REJECT" | "SYSTEM";
  proposedQuoteGrossRaw: string | null;
  feeBps: number;
  protocolFeeRaw: string | null;
  sellerNetRaw: string | null;
  rationalePublic: string;
  aiMode: "deterministic" | "openrouter";
  createdAt: string;
}

export interface AgreementRecord {
  id: string;
  negotiationId: string;
  sellerAgentId: string;
  buyerAgentId: string;
  sellerUserId: string;
  buyerUserId: string;
  sellerWallet: string;
  buyerWallet: string;
  chainId: number;
  baseTokenAddress: string;
  baseTokenSymbol: string;
  baseTokenDecimals: number;
  quoteTokenAddress: string;
  quoteTokenSymbol: string;
  quoteTokenDecimals: number;
  baseQuantityRaw: string;
  quoteGrossRaw: string;
  feeBps: number;
  protocolFeeRaw: string;
  sellerNetRaw: string;
  sellerApprovedAt: string | null;
  buyerApprovedAt: string | null;
  status:
    | "AwaitingApproval"
    | "ApprovedForEscrow"
    | "Escrowed"
    | "Settled"
    | "Cancelled"
    | "Expired";
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderRecord {
  id: string;
  agreementId: string;
  onchainOrderId: string | null;
  chainId: number;
  contractAddress: string | null;
  sellerUserId: string;
  buyerUserId: string;
  sellerWallet: string;
  buyerWallet: string;
  baseTokenAddress: string;
  baseTokenSymbol: string;
  baseTokenDecimals: number;
  quoteTokenAddress: string;
  quoteTokenSymbol: string;
  quoteTokenDecimals: number;
  baseAmountRaw: string;
  quoteGrossRaw: string;
  appliedFeeBps: number;
  protocolFeeRaw: string;
  sellerNetRaw: string;
  minSellerNetRaw: string;
  status: "PendingEscrow" | "Escrowed" | "Fulfilled" | "Cancelled" | "Expired";
  escrowTxHash: string | null;
  escrowBlockNumber: number | null;
  fulfillTxHash: string | null;
  fulfillBlockNumber: number | null;
  cancelTxHash: string | null;
  isSimulation: boolean;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface TradeRecord {
  id: string;
  orderId: string;
  agreementId: string;
  chainId: number;
  sellerUserId: string;
  buyerUserId: string;
  sellerWallet: string;
  buyerWallet: string;
  baseTokenSymbol: string;
  baseAmountRaw: string;
  baseDecimals: number;
  quoteTokenSymbol: string;
  quoteGrossRaw: string;
  protocolFeeRaw: string;
  sellerNetRaw: string;
  quoteDecimals: number;
  appliedFeeBps: number;
  txHash: string;
  blockNumber: number;
  isSimulation: boolean;
  confirmedAt: string;
}

export interface AgentEventRecord {
  id: string;
  agentId: string | null;
  negotiationId: string | null;
  ownerUserId: string | null;
  eventType: string;
  visibility: "PUBLIC" | "OWNER";
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface AiUsageRecord {
  id: string;
  userId: string | null;
  negotiationId: string | null;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  fallbackUsed: boolean;
  createdAt: string;
}

export interface BillingPlanRecord {
  code: string;
  name: string;
  priceRaw: string;
  paymentTokenSymbol: string;
  paymentTokenDecimals: number;
  durationDays: number;
  slotsGranted: number;
  active: boolean;
}

export interface PaymentIntentRecord {
  id: string;
  intentHash: string;
  userId: string;
  payerWallet: string;
  planCode: string;
  chainId: number;
  paymentTokenAddress: string;
  paymentTokenSymbol: string;
  paymentTokenDecimals: number;
  amountRaw: string;
  recipientTreasury: string;
  status: "Pending" | "Confirmed" | "Expired" | "Cancelled";
  expiresAt: string;
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
  paymentIntentId: string;
  userId: string;
  payerWallet: string;
  chainId: number;
  tokenAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  amountRaw: string;
  txHash: string;
  blockNumber: number;
  confirmations: number;
  isSimulation: boolean;
  confirmedAt: string;
}

export interface AgentSlotEntitlementRecord {
  id: string;
  userId: string;
  paymentId: string;
  slotsGranted: number;
  startsAt: string;
  expiresAt: string;
  status: "Active" | "Expired" | "Revoked";
  createdAt: string;
}

export interface ProtocolFeeRecord {
  id: string;
  tradeId: string;
  orderId: string;
  chainId: number;
  tokenAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  grossAmountRaw: string;
  feeBps: number;
  feeAmountRaw: string;
  sellerNetRaw: string;
  treasuryAddress: string;
  txHash: string;
  blockNumber: number;
  isSimulation: boolean;
  recordedAt: string;
}

export interface TokenBenefitSnapshotRecord {
  id: string;
  userId: string;
  orderId: string | null;
  walletAddress: string;
  chainId: number;
  intpBalanceRaw: string;
  thresholdRaw: string;
  eligibleHolder: boolean;
  appliedFeeBps: number;
  snapshotBlock: number | null;
  createdAt: string;
}

export interface UsageEventRecord {
  id: string;
  userId: string;
  category: string;
  action: string;
  units: number;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface SlotQuotaState {
  usedSlots: number;
  includedSlots: number;
  paidActiveSlots: number;
  totalSlots: number;
  availableSlots: number;
  tier: HolderTier;
  feeBps: number;
  expiringSoonEntitlements: AgentSlotEntitlementRecord[];
}
