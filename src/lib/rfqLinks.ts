import { BRAND } from "@/config/brand";
import { formatTokenUnits } from "@/lib/math";
import { SOLANA_TOKEN_PRESETS, isValidTokenAddress } from "@/lib/tokens";
import type { AgentRecord, AgentSide, PublicAgentView } from "@/lib/types";

export interface RfqTicketPayload {
  id?: string;
  side: AgentSide;
  baseTokenAddress: string;
  baseTokenSymbol: string;
  baseTokenDecimals: number;
  quoteTokenAddress: string;
  quoteTokenSymbol: string;
  quoteTokenDecimals: number;
  quantityHuman: string;
  makerWallet?: string;
  lockCounterparty?: boolean;
  isPrivate?: boolean;
  expiresAt?: string;
  label?: string;
}

function findPresetBySymbol(symbol: string) {
  const clean = symbol.trim().toUpperCase().replace(/^\$/, "");
  return SOLANA_TOKEN_PRESETS.find((t) => t.symbol.toUpperCase() === clean);
}

function findPresetByAddress(address: string) {
  const clean = address.trim();
  return SOLANA_TOKEN_PRESETS.find((t) => t.address === clean);
}

export function formatHumanQuantityDisplay(qty: string): string {
  const num = Number(qty.replace(/,/g, "").trim());
  if (!Number.isFinite(num) || num <= 0) return qty;
  if (num >= 1_000) {
    return num.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  if (num >= 1) {
    return num.toLocaleString("en-US", { maximumFractionDigits: 4 });
  }
  return qty;
}

export function buildRfqTicketFromAgent(
  agent: AgentRecord | PublicAgentView
): RfqTicketPayload {
  const basePreset =
    (agent.baseTokenAddress ? findPresetByAddress(agent.baseTokenAddress) : undefined) ||
    findPresetBySymbol(agent.baseTokenSymbol);
  const quotePreset =
    (agent.quoteTokenAddress ? findPresetByAddress(agent.quoteTokenAddress) : undefined) ||
    findPresetBySymbol(agent.quoteTokenSymbol);

  const isFullRecord = "ownerWallet" in agent;
  const isPrivate = isFullRecord ? !agent.publicVisibility : false;

  return {
    id: agent.id,
    side: agent.side,
    baseTokenAddress: agent.baseTokenAddress || basePreset?.address || "",
    baseTokenSymbol: agent.baseTokenSymbol,
    baseTokenDecimals: agent.baseTokenDecimals,
    quoteTokenAddress: agent.quoteTokenAddress || quotePreset?.address || "",
    quoteTokenSymbol: agent.quoteTokenSymbol,
    quoteTokenDecimals: agent.quoteTokenDecimals,
    quantityHuman: formatTokenUnits(agent.quantityRaw, agent.baseTokenDecimals).replace(/,/g, ""),
    makerWallet: isFullRecord ? agent.ownerWallet : undefined,
    lockCounterparty: isPrivate,
    isPrivate,
    expiresAt: agent.expiresAt,
    label: agent.name,
  };
}

export function buildRfqSharePath(ticket: RfqTicketPayload): string {
  const qs = new URLSearchParams();

  if (ticket.id) qs.set("id", ticket.id);
  qs.set("side", ticket.side);

  const basePreset =
    (ticket.baseTokenAddress ? findPresetByAddress(ticket.baseTokenAddress) : undefined) ||
    findPresetBySymbol(ticket.baseTokenSymbol);
  const quotePreset =
    (ticket.quoteTokenAddress ? findPresetByAddress(ticket.quoteTokenAddress) : undefined) ||
    findPresetBySymbol(ticket.quoteTokenSymbol);

  if (
    basePreset &&
    (!ticket.baseTokenAddress || basePreset.address === ticket.baseTokenAddress.trim())
  ) {
    qs.set("base", basePreset.symbol);
  } else {
    qs.set("base", ticket.baseTokenSymbol);
    if (ticket.baseTokenAddress) qs.set("baseAddr", ticket.baseTokenAddress.trim());
    qs.set("baseDec", String(ticket.baseTokenDecimals));
  }

  if (
    quotePreset &&
    (!ticket.quoteTokenAddress || quotePreset.address === ticket.quoteTokenAddress.trim())
  ) {
    qs.set("quote", quotePreset.symbol);
  } else {
    qs.set("quote", ticket.quoteTokenSymbol);
    if (ticket.quoteTokenAddress) qs.set("quoteAddr", ticket.quoteTokenAddress.trim());
    qs.set("quoteDec", String(ticket.quoteTokenDecimals));
  }

  qs.set("qty", ticket.quantityHuman.replace(/,/g, "").trim());

  if (ticket.makerWallet && isValidTokenAddress(ticket.makerWallet) && ticket.lockCounterparty) {
    qs.set("maker", ticket.makerWallet.trim());
  }
  if (ticket.isPrivate) {
    qs.set("priv", "1");
  }

  return `/rfq?${qs.toString()}`;
}

export const Munara_CANONICAL_ORIGIN = BRAND.url;
export const Protocol_CANONICAL_ORIGIN = Munara_CANONICAL_ORIGIN;

export function buildRfqShareUrl(
  ticket: RfqTicketPayload,
  origin = Munara_CANONICAL_ORIGIN
): string {
  const baseOrigin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : origin.replace(/\/$/, "");
  return `${baseOrigin}${buildRfqSharePath(ticket)}`;
}

export function parseRfqTicketFromSearchParams(
  params: Pick<URLSearchParams, "get">
): RfqTicketPayload | null {
  const rawSide = params.get("side")?.toUpperCase();
  const rawBase = params.get("base") || params.get("baseSym");
  const rawQuote = params.get("quote") || params.get("quoteSym");
  const rawQty = params.get("qty")?.replace(/,/g, "").trim();
  const id = params.get("id")?.trim() || undefined;

  if (!rawSide && !rawBase && !rawQty && !id) {
    return null;
  }

  const side: AgentSide = rawSide === "BUY" ? "BUY" : "SELL";
  const basePreset = rawBase ? findPresetBySymbol(rawBase) : SOLANA_TOKEN_PRESETS[0];
  const quotePreset = rawQuote ? findPresetBySymbol(rawQuote) : SOLANA_TOKEN_PRESETS[1];

  const paramBaseAddr = params.get("baseAddr")?.trim();
  const paramQuoteAddr = params.get("quoteAddr")?.trim();
  const rawBaseDec = params.get("baseDec");
  const rawQuoteDec = params.get("quoteDec");
  const paramBaseDec =
    rawBaseDec !== null && rawBaseDec.trim() !== "" ? Number(rawBaseDec) : NaN;
  const paramQuoteDec =
    rawQuoteDec !== null && rawQuoteDec.trim() !== "" ? Number(rawQuoteDec) : NaN;

  const baseTokenAddress =
    paramBaseAddr && isValidTokenAddress(paramBaseAddr)
      ? paramBaseAddr
      : basePreset?.address || SOLANA_TOKEN_PRESETS[0].address;
  const baseTokenSymbol =
    basePreset?.symbol || rawBase?.trim().toUpperCase() || SOLANA_TOKEN_PRESETS[0].symbol;
  const baseTokenDecimals =
    Number.isFinite(paramBaseDec) && paramBaseDec >= 0 && paramBaseDec <= 18
      ? paramBaseDec
      : basePreset?.decimals ?? 9;

  const quoteTokenAddress =
    paramQuoteAddr && isValidTokenAddress(paramQuoteAddr)
      ? paramQuoteAddr
      : quotePreset?.address || SOLANA_TOKEN_PRESETS[1].address;
  const quoteTokenSymbol =
    quotePreset?.symbol || rawQuote?.trim().toUpperCase() || SOLANA_TOKEN_PRESETS[1].symbol;
  const quoteTokenDecimals =
    Number.isFinite(paramQuoteDec) && paramQuoteDec >= 0 && paramQuoteDec <= 18
      ? paramQuoteDec
      : quotePreset?.decimals ?? 6;

  const parsedQtyNum = rawQty ? Number(rawQty) : NaN;
  const quantityHuman =
    rawQty && Number.isFinite(parsedQtyNum) && parsedQtyNum > 0 ? rawQty : "5";

  const makerParam = params.get("maker")?.trim();
  const makerWallet =
    makerParam && isValidTokenAddress(makerParam) ? makerParam : undefined;
  const isPrivate = params.get("priv") === "1" || Boolean(makerWallet);

  return {
    id,
    side,
    baseTokenAddress,
    baseTokenSymbol,
    baseTokenDecimals,
    quoteTokenAddress,
    quoteTokenSymbol,
    quoteTokenDecimals,
    quantityHuman,
    makerWallet,
    lockCounterparty: Boolean(makerWallet),
    isPrivate,
  };
}

export function buildCounterCreateHref(ticket: RfqTicketPayload): string {
  const counterSide: AgentSide = ticket.side === "SELL" ? "BUY" : "SELL";
  const qs = new URLSearchParams({
    side: counterSide,
    baseAddr: ticket.baseTokenAddress,
    baseSym: ticket.baseTokenSymbol,
    baseDec: String(ticket.baseTokenDecimals),
    quoteAddr: ticket.quoteTokenAddress,
    quoteSym: ticket.quoteTokenSymbol,
    quoteDec: String(ticket.quoteTokenDecimals),
    qty: ticket.quantityHuman.replace(/,/g, "").trim(),
    autoLimit: "1",
    rfq: "1",
  });
  if (ticket.id) {
    qs.set("rfqId", ticket.id);
  }
  if (ticket.makerWallet && ticket.lockCounterparty) {
    qs.set("counterparty", ticket.makerWallet);
  }
  return `/app/create?${qs.toString()}`;
}

export function buildRfqXIntentUrl(
  ticket: RfqTicketPayload,
  shareUrl?: string
): string {
  const url = shareUrl || buildRfqShareUrl(ticket, Munara_CANONICAL_ORIGIN);
  const verb = ticket.side === "SELL" ? "Selling" : "Buying";
  const baseTag =
    ticket.baseTokenSymbol.toUpperCase() === BRAND.tokenCode
      ? BRAND.tokenSymbol
      : ticket.baseTokenSymbol;
  const quoteTag =
    ticket.quoteTokenSymbol.toUpperCase() === BRAND.tokenCode
      ? BRAND.tokenSymbol
      : ticket.quoteTokenSymbol;
  const qtyDisplay = formatHumanQuantityDisplay(ticket.quantityHuman);

  const text = [
    `OTC Deal Ticket on ${BRAND.xHandle}: ${verb} ${qtyDisplay} ${baseTag} for ${quoteTag} on Solana Mainnet.`,
    `0% DEX slippage. Non-custodial atomic settlement.`,
    `Inspect or fill directly:`,
  ].join("\n");

  const intent = new URLSearchParams({
    text,
    url,
  });
  return `https://x.com/intent/tweet?${intent.toString()}`;
}
