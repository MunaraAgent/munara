/**
 * Non-custodial Solana Mainnet (`mainnet-beta`) Transaction Builders:
 * 1. Slot Entitlement Purchase (`Munara OTC Program` Opcode `0x02` + `0.20 USDC` SPL TransferChecked + Memo intent tag)
 * 2. Bilateral Atomic Co-Signed OTC Swap (`Munara OTC Program` Opcode `0x01` invariant check +
 *    `SystemProgram.transfer` + `SPL Token / Token-2022 TransferChecked` + idempotent ATA provisioning +
 *    protocol fee split to Munara Treasury + immutable SPL Memo order tag)
 */

import {
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { MunaraOtcProgramAddress, SOLANA_MAINNET_DEFAULTS } from "@/config/env";
import {
  SOLANA_PROGRAM_IDS,
  deriveIdentifierNonceU64,
  type InjectedSolanaProvider,
} from "@/lib/solana";
import { isNativeSolAddress } from "@/lib/tokens";

export { deriveIdentifierNonceU64 };
export const MunaraOtcProgramId = new PublicKey(MunaraOtcProgramAddress);
export const MEMO_PROGRAM_ID = new PublicKey(SOLANA_PROGRAM_IDS.MEMO);
export const SPL_TOKEN_PROGRAM_ID = new PublicKey(SOLANA_PROGRAM_IDS.SPL_TOKEN);
export const TOKEN_2022_PROGRAM_ID = new PublicKey(SOLANA_PROGRAM_IDS.TOKEN_2022);
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(SOLANA_PROGRAM_IDS.ASSOCIATED_TOKEN);
export const SYSVAR_RENT_PUBKEY = new PublicKey("SysvarRent111111111111111111111111111111111");

export function getSolanaConnection(rpcUrl?: string): Connection {
  return new Connection(rpcUrl || SOLANA_MAINNET_DEFAULTS.rpcUrl, "confirmed");
}

/**
 * Encodes `ValidateAtomicOtcSettlement` (Opcode `0x01`, 42 bytes) for the live Munara OTC Program
 * (`6rgaSmNYwK87DpaEmj2Ya18gL4S5v4ihNMsYaXdkjwXR`).
 */
export function createMunaraOtcSettlementInstruction(params: {
  seller: PublicKey;
  buyer: PublicKey;
  treasury: PublicKey;
  appliedFeeBps: number;
  quantityRaw: bigint;
  sellerNetRaw: bigint;
  protocolFeeRaw: bigint;
  minSellerNetRaw: bigint;
  orderId: string;
  programId?: PublicKey;
}): TransactionInstruction {
  const data = Buffer.alloc(42);
  data.writeUInt8(1, 0); // Opcode 0x01: ValidateAtomicOtcSettlement
  data.writeUInt8(params.appliedFeeBps & 0xff, 1);
  data.writeBigUInt64LE(params.quantityRaw, 2);
  data.writeBigUInt64LE(params.sellerNetRaw, 10);
  data.writeBigUInt64LE(params.protocolFeeRaw, 18);
  data.writeBigUInt64LE(params.minSellerNetRaw, 26);
  data.writeBigUInt64LE(deriveIdentifierNonceU64(params.orderId), 34);

  return new TransactionInstruction({
    programId: params.programId || MunaraOtcProgramId,
    keys: [
      { pubkey: params.seller, isSigner: true, isWritable: true },
      { pubkey: params.buyer, isSigner: true, isWritable: true },
      { pubkey: params.treasury, isSigner: false, isWritable: true },
    ],
    data,
  });
}

/**
 * Encodes `ValidateSlotEntitlementPayment` (Opcode `0x02`, 18 bytes) for the live Munara OTC Program
 * (`6rgaSmNYwK87DpaEmj2Ya18gL4S5v4ihNMsYaXdkjwXR`).
 */
export function createMunaraSlotPaymentInstruction(params: {
  payer: PublicKey;
  treasury: PublicKey;
  durationDays: number;
  amountRaw: bigint;
  paymentIntentId: string;
  programId?: PublicKey;
}): TransactionInstruction {
  const data = Buffer.alloc(18);
  data.writeUInt8(2, 0); // Opcode 0x02: ValidateSlotEntitlementPayment
  data.writeUInt8(Math.max(1, Math.min(255, params.durationDays)), 1);
  data.writeBigUInt64LE(params.amountRaw, 2);
  data.writeBigUInt64LE(deriveIdentifierNonceU64(params.paymentIntentId), 10);

  return new TransactionInstruction({
    programId: params.programId || MunaraOtcProgramId,
    keys: [
      { pubkey: params.payer, isSigner: true, isWritable: true },
      { pubkey: params.treasury, isSigner: false, isWritable: true },
    ],
    data,
  });
}

export function deriveAssociatedTokenAddress(
  owner: PublicKey,
  mint: PublicKey,
  tokenProgramId: PublicKey = SPL_TOKEN_PROGRAM_ID
): PublicKey {
  const [ata] = PublicKey.findProgramAddressSync(
    [owner.toBuffer(), tokenProgramId.toBuffer(), mint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  return ata;
}

/**
 * Associated Token Account `CreateIdempotent` instruction (opcode `1` in ATA program):
 * safely creates the recipient's ATA if missing and succeeds as a no-op if it already exists.
 */
export function createIdempotentAtaInstruction(params: {
  payer: PublicKey;
  ata: PublicKey;
  owner: PublicKey;
  mint: PublicKey;
  tokenProgramId?: PublicKey;
}): TransactionInstruction {
  const tokenProg = params.tokenProgramId || SPL_TOKEN_PROGRAM_ID;
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: params.payer, isSigner: true, isWritable: true },
      { pubkey: params.ata, isSigner: false, isWritable: true },
      { pubkey: params.owner, isSigner: false, isWritable: false },
      { pubkey: params.mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: tokenProg, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

/**
 * SPL Token / Token-2022 `TransferChecked` instruction (opcode `12` + u64 LE amount + u8 decimals).
 */
export function createSplTransferCheckedInstruction(params: {
  sourceAta: PublicKey;
  mint: PublicKey;
  destinationAta: PublicKey;
  owner: PublicKey;
  amountRaw: bigint;
  decimals: number;
  tokenProgramId?: PublicKey;
}): TransactionInstruction {
  const tokenProg = params.tokenProgramId || SPL_TOKEN_PROGRAM_ID;
  const data = Buffer.alloc(10);
  data.writeUInt8(12, 0);
  data.writeBigUInt64LE(params.amountRaw, 1);
  data.writeUInt8(params.decimals, 9);

  return new TransactionInstruction({
    programId: tokenProg,
    keys: [
      { pubkey: params.sourceAta, isSigner: false, isWritable: true },
      { pubkey: params.mint, isSigner: false, isWritable: false },
      { pubkey: params.destinationAta, isSigner: false, isWritable: true },
      { pubkey: params.owner, isSigner: true, isWritable: false },
    ],
    data,
  });
}

export function createMemoInstruction(memoText: string, signer?: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: signer ? [{ pubkey: signer, isSigner: true, isWritable: false }] : [],
    data: Buffer.from(memoText, "utf8"),
  });
}

async function detectTokenProgramForMint(
  connection: Connection,
  mint: PublicKey
): Promise<PublicKey> {
  try {
    const info = await connection.getAccountInfo(mint, "confirmed");
    if (info?.owner && info.owner.equals(TOKEN_2022_PROGRAM_ID)) {
      return TOKEN_2022_PROGRAM_ID;
    }
  } catch {
    // Default to standard SPL Token program
  }
  return SPL_TOKEN_PROGRAM_ID;
}

export async function appendAssetTransferInstructions(params: {
  connection: Connection;
  tx: Transaction;
  feePayer: PublicKey;
  fromWallet: PublicKey;
  toWallet: PublicKey;
  tokenAddress: string;
  amountRaw: bigint;
  decimals: number;
}): Promise<void> {
  if (params.amountRaw <= 0n) return;

  if (isNativeSolAddress(params.tokenAddress)) {
    params.tx.add(
      SystemProgram.transfer({
        fromPubkey: params.fromWallet,
        toPubkey: params.toWallet,
        lamports: params.amountRaw,
      })
    );
    return;
  }

  const mint = new PublicKey(params.tokenAddress.trim());
  const tokenProgramId = await detectTokenProgramForMint(params.connection, mint);
  const sourceAta = deriveAssociatedTokenAddress(params.fromWallet, mint, tokenProgramId);
  const destAta = deriveAssociatedTokenAddress(params.toWallet, mint, tokenProgramId);

  params.tx.add(
    createIdempotentAtaInstruction({
      payer: params.feePayer,
      ata: destAta,
      owner: params.toWallet,
      mint,
      tokenProgramId,
    }),
    createSplTransferCheckedInstruction({
      sourceAta,
      mint,
      destinationAta: destAta,
      owner: params.fromWallet,
      amountRaw: params.amountRaw,
      decimals: params.decimals,
      tokenProgramId,
    })
  );
}

/**
 * Builds and broadcasts a real Solana Mainnet USDC slot entitlement payment verified on-chain
 * by the Munara OTC Program (`6rgaSmNYwK87DpaEmj2Ya18gL4S5v4ihNMsYaXdkjwXR`).
 */
export async function executeSolanaSlotPayment(params: {
  provider: InjectedSolanaProvider;
  payerAddress: string;
  treasuryAddress: string;
  paymentMintAddress: string;
  amountRaw: bigint;
  decimals: number;
  paymentIntentId: string;
  durationDays?: number;
  rpcUrl?: string;
}): Promise<string> {
  const connection = getSolanaConnection(params.rpcUrl);
  const payer = new PublicKey(params.payerAddress.trim());
  const treasury = new PublicKey(params.treasuryAddress.trim());

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({
    feePayer: payer,
    recentBlockhash: blockhash,
  });

  tx.add(
    createMunaraSlotPaymentInstruction({
      payer,
      treasury,
      durationDays: params.durationDays ?? 30,
      amountRaw: params.amountRaw,
      paymentIntentId: params.paymentIntentId,
    })
  );

  await appendAssetTransferInstructions({
    connection,
    tx,
    feePayer: payer,
    fromWallet: payer,
    toWallet: treasury,
    tokenAddress: params.paymentMintAddress,
    amountRaw: params.amountRaw,
    decimals: params.decimals,
  });

  tx.add(createMemoInstruction(`munara:slot:${params.paymentIntentId}`, payer));

  return signAndBroadcastTransaction(connection, params.provider, tx, lastValidBlockHeight);
}

/**
 * Builds a single non-custodial co-signed Solana Mainnet Atomic OTC Swap transaction:
 * - Invokes `Munara OTC Program` (`6rgaSmNYwK87DpaEmj2Ya18gL4S5v4ihNMsYaXdkjwXR`) Opcode `0x01`
 *   enforcing bilateral co-signatures, seller net-floor invariant, and 50 bps fee cap
 * - Seller transfers exact `quantityRaw` of Base asset -> Buyer
 * - Buyer transfers exact `sellerNetRaw` of Quote asset -> Seller
 * - Buyer transfers exact `protocolFeeRaw` of Quote asset -> Munara Treasury
 * - Records immutable `munara:otc:<orderId>` SPL Memo
 */
export async function buildSolanaAtomicOtcTransaction(params: {
  orderId: string;
  sellerAddress: string;
  buyerAddress: string;
  treasuryAddress: string;
  baseTokenAddress: string;
  baseTokenDecimals: number;
  quantityRaw: bigint;
  quoteTokenAddress: string;
  quoteTokenDecimals: number;
  sellerNetRaw: bigint;
  protocolFeeRaw: bigint;
  minSellerNetRaw?: bigint;
  appliedFeeBps?: number;
  feePayerRole?: "SELLER" | "BUYER";
  rpcUrl?: string;
}): Promise<{ tx: Transaction; lastValidBlockHeight: number }> {
  const connection = getSolanaConnection(params.rpcUrl);
  const seller = new PublicKey(params.sellerAddress.trim());
  const buyer = new PublicKey(params.buyerAddress.trim());
  const treasury = new PublicKey(params.treasuryAddress.trim());
  const feePayer = params.feePayerRole === "SELLER" ? seller : buyer;

  const grossRaw = params.sellerNetRaw + params.protocolFeeRaw;
  const derivedFeeBps =
    params.appliedFeeBps ??
    (grossRaw > 0n ? Number((params.protocolFeeRaw * 10_000n) / grossRaw) : 20);
  const minSellerNetRaw = params.minSellerNetRaw ?? params.sellerNetRaw;

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({
    feePayer,
    recentBlockhash: blockhash,
  });

  // Invariant check on-chain via executable Munara OTC Program
  tx.add(
    createMunaraOtcSettlementInstruction({
      seller,
      buyer,
      treasury,
      appliedFeeBps: derivedFeeBps,
      quantityRaw: params.quantityRaw,
      sellerNetRaw: params.sellerNetRaw,
      protocolFeeRaw: params.protocolFeeRaw,
      minSellerNetRaw,
      orderId: params.orderId,
    })
  );

  // Leg 1: Seller -> Buyer (Base asset)
  await appendAssetTransferInstructions({
    connection,
    tx,
    feePayer,
    fromWallet: seller,
    toWallet: buyer,
    tokenAddress: params.baseTokenAddress,
    amountRaw: params.quantityRaw,
    decimals: params.baseTokenDecimals,
  });

  // Leg 2: Buyer -> Seller (Net quote proceeds)
  await appendAssetTransferInstructions({
    connection,
    tx,
    feePayer,
    fromWallet: buyer,
    toWallet: seller,
    tokenAddress: params.quoteTokenAddress,
    amountRaw: params.sellerNetRaw,
    decimals: params.quoteTokenDecimals,
  });

  // Leg 3: Buyer -> Munara Treasury (Protocol settlement fee)
  if (params.protocolFeeRaw > 0n) {
    await appendAssetTransferInstructions({
      connection,
      tx,
      feePayer,
      fromWallet: buyer,
      toWallet: treasury,
      tokenAddress: params.quoteTokenAddress,
      amountRaw: params.protocolFeeRaw,
      decimals: params.quoteTokenDecimals,
    });
  }

  tx.add(createMemoInstruction(`munara:otc:${params.orderId}`));

  return { tx, lastValidBlockHeight };
}

/**
 * Partially signs an atomic OTC swap transaction (Seller stages leg 1) and returns serialized base64.
 */
export async function partialSignSolanaTransactionBase64(
  provider: InjectedSolanaProvider,
  tx: Transaction
): Promise<string> {
  if (typeof provider.signTransaction !== "function") {
    throw new Error("Connected Solana wallet does not support partial transaction signing.");
  }
  const signed = await provider.signTransaction(tx);
  const raw = signed.serialize({
    requireAllSignatures: false,
    verifySignatures: false,
  });
  return Buffer.from(raw).toString("base64");
}

/**
 * Counterparty co-signs a partially signed base64 Solana OTC transaction and broadcasts atomically.
 */
export async function cosignAndBroadcastSolanaTransaction(params: {
  provider: InjectedSolanaProvider;
  partialTxBase64: string;
  rpcUrl?: string;
}): Promise<string> {
  const connection = getSolanaConnection(params.rpcUrl);
  const tx = Transaction.from(Buffer.from(params.partialTxBase64, "base64"));
  return signAndBroadcastTransaction(connection, params.provider, tx);
}

export async function signAndBroadcastTransaction(
  connection: Connection,
  provider: InjectedSolanaProvider,
  tx: Transaction,
  lastValidBlockHeight?: number
): Promise<string> {
  let signature = "";

  if (typeof provider.signTransaction === "function") {
    const signedTx = await provider.signTransaction(tx);
    const rawTx = signedTx.serialize();
    signature = await connection.sendRawTransaction(rawTx, {
      skipPreflight: false,
      preflightCommitment: "confirmed",
    });
  } else if (typeof provider.signAndSendTransaction === "function") {
    const res = await provider.signAndSendTransaction(tx, {
      preflightCommitment: "confirmed",
    });
    signature = typeof res === "string" ? res : res.signature;
  } else {
    throw new Error("Connected Solana wallet cannot sign transactions.");
  }

  if (lastValidBlockHeight && tx.recentBlockhash) {
    await connection.confirmTransaction(
      {
        signature,
        blockhash: tx.recentBlockhash,
        lastValidBlockHeight,
      },
      "confirmed"
    );
  } else {
    await connection.confirmTransaction(signature, "confirmed");
  }

  return signature;
}
