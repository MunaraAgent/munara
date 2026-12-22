/**
 * Exact BigInt Token & Protocol Fee Mathematics for Munara.
 * Zero IEEE-754 floating-point arithmetic is used for token quantities or settlement fees.
 *
 * Rounding & Dust Policy (matches MunaraEscrow.sol bit-for-bit):
 *   protocolFee = (grossQuote * feeBps) / 10_000n   (integer floor division)
 *   sellerNet   = grossQuote - protocolFee
 * Sub-basis-point fractional dust stays with the seller.
 */

export const BPS_DENOMINATOR = 10_000n;
export const HARD_MAX_FEE_BPS = 50; // 0.50% hard protocol ceiling
export const DEFAULT_BASE_FEE_BPS = 20; // 0.20%
export const DEFAULT_HOLDER_FEE_BPS = 10; // 0.10%

export function parseTokenUnits(humanValue: string, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error(`Invalid token decimals: ${decimals}`);
  }
  const cleaned = humanValue.trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`Invalid non-negative decimal token amount: "${humanValue}"`);
  }
  const [wholePart, fracPart = ""] = cleaned.split(".");
  if (fracPart.length > decimals) {
    throw new Error(
      `Amount "${humanValue}" exceeds maximum precision of ${decimals} decimals`
    );
  }
  const paddedFrac = fracPart.padEnd(decimals, "0");
  const combined = `${wholePart}${paddedFrac}`.replace(/^0+(?=\d)/, "");
  return BigInt(combined || "0");
}

export function formatTokenUnits(
  rawValue: bigint | string,
  decimals: number,
  maxDisplayDecimals = 6
): string {
  const value = typeof rawValue === "string" ? BigInt(rawValue) : rawValue;
  if (value < 0n) {
    return `-${formatTokenUnits(-value, decimals, maxDisplayDecimals)}`;
  }
  if (decimals === 0) {
    return addThousandsSeparators(value.toString());
  }
  const str = value.toString().padStart(decimals + 1, "0");
  const whole = str.slice(0, str.length - decimals);
  let frac = str.slice(str.length - decimals);
  if (maxDisplayDecimals < decimals) {
    frac = frac.slice(0, maxDisplayDecimals);
  }
  frac = frac.replace(/0+$/, "");
  const formattedWhole = addThousandsSeparators(whole);
  return frac.length > 0 ? `${formattedWhole}.${frac}` : formattedWhole;
}

export function formatTokenUnitsExact(
  rawValue: bigint | string,
  decimals: number
): string {
  const value = typeof rawValue === "string" ? BigInt(rawValue) : rawValue;
  if (decimals === 0) return value.toString();
  const str = value.toString().padStart(decimals + 1, "0");
  const whole = str.slice(0, str.length - decimals);
  const frac = str.slice(str.length - decimals).replace(/0+$/, "");
  return frac.length > 0 ? `${whole}.${frac}` : whole;
}

function addThousandsSeparators(intStr: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export interface SettlementFeeBreakdown {
  grossQuote: bigint;
  feeBps: number;
  protocolFee: bigint;
  sellerNet: bigint;
}

export function calculateSettlementBreakdown(
  grossQuote: bigint | string,
  feeBps: number
): SettlementFeeBreakdown {
  const gross = typeof grossQuote === "string" ? BigInt(grossQuote) : grossQuote;
  if (gross <= 0n) {
    throw new Error("Gross quote amount must be strictly positive");
  }
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > HARD_MAX_FEE_BPS) {
    throw new Error(`Fee basis points (${feeBps}) out of allowed [0, ${HARD_MAX_FEE_BPS}] range`);
  }
  const protocolFee = (gross * BigInt(feeBps)) / BPS_DENOMINATOR;
  const sellerNet = gross - protocolFee;
  return {
    grossQuote: gross,
    feeBps,
    protocolFee,
    sellerNet,
  };
}

/**
 * Computes the exact smallest integer gross quote G such that:
 *   G - floor((G * feeBps) / 10_000) >= minSellerNet
 */
export function minGrossForSellerNet(
  minSellerNet: bigint | string,
  feeBps: number
): bigint {
  const targetNet = typeof minSellerNet === "string" ? BigInt(minSellerNet) : minSellerNet;
  if (targetNet <= 0n) {
    throw new Error("Seller minimum net receive must be strictly positive");
  }
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > HARD_MAX_FEE_BPS) {
    throw new Error(`Invalid feeBps: ${feeBps}`);
  }
  if (feeBps === 0) return targetNet;

  const netKeepBps = BPS_DENOMINATOR - BigInt(feeBps);
  // Initial ceiling estimate: ceil(targetNet * 10000 / (10000 - feeBps))
  let g = (targetNet * BPS_DENOMINATOR + netKeepBps - 1n) / netKeepBps;

  // Step down if floor rounding on fee allows a 1-unit smaller gross
  while (g > 1n) {
    const prev = g - 1n;
    const prevNet = prev - (prev * BigInt(feeBps)) / BPS_DENOMINATOR;
    if (prevNet >= targetNet) {
      g = prev;
    } else {
      break;
    }
  }
  // Step up if needed
  while (g - (g * BigInt(feeBps)) / BPS_DENOMINATOR < targetNet) {
    g += 1n;
  }
  return g;
}

export interface ConstraintValidationResult {
  valid: boolean;
  reason?: string;
  breakdown?: SettlementFeeBreakdown;
  minRequiredGross?: bigint;
}

/**
 * Authoritative deterministic check enforcing both Buyer's maximum gross spend
 * and Seller's minimum NET receive after protocol settlement fees.
 */
export function validateAgreementConstraints(params: {
  quoteGross: bigint | string;
  feeBps: number;
  sellerMinNet: bigint | string;
  buyerMaxGross: bigint | string;
}): ConstraintValidationResult {
  const gross = typeof params.quoteGross === "string" ? BigInt(params.quoteGross) : params.quoteGross;
  const sellerMinNet =
    typeof params.sellerMinNet === "string" ? BigInt(params.sellerMinNet) : params.sellerMinNet;
  const buyerMaxGross =
    typeof params.buyerMaxGross === "string" ? BigInt(params.buyerMaxGross) : params.buyerMaxGross;

  if (gross <= 0n) {
    return { valid: false, reason: "GROSS_MUST_BE_POSITIVE" };
  }
  const minRequiredGross = minGrossForSellerNet(sellerMinNet, params.feeBps);
  const breakdown = calculateSettlementBreakdown(gross, params.feeBps);

  if (gross > buyerMaxGross) {
    return {
      valid: false,
      reason: "EXCEEDS_BUYER_MAX_SPEND",
      breakdown,
      minRequiredGross,
    };
  }
  if (breakdown.sellerNet < sellerMinNet) {
    return {
      valid: false,
      reason: "BELOW_SELLER_NET_MINIMUM",
      breakdown,
      minRequiredGross,
    };
  }
  return {
    valid: true,
    breakdown,
    minRequiredGross,
  };
}
