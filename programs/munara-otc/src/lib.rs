//! Munara Non-Custodial Bilateral OTC Settlement & Invariant Verifier Program
//!
//! Deployed on Solana Mainnet (`mainnet-beta`):
//! `6rgaSmNYwK87DpaEmj2Ya18gL4S5v4ihNMsYaXdkjwXR`
//!
//! Enforces atomic bilateral co-signing, anti-self-trade isolation, exact BigInt
//! seller net-floor protection (`seller_net_raw >= min_seller_net_raw`), protocol
//! fee ceiling (`<= 50 bps`), and non-recurring USDC slot entitlement floors.

use solana_program::{
    account_info::{next_account_info, AccountInfo},
    declare_id, entrypoint,
    entrypoint::ProgramResult,
    msg,
    program_error::ProgramError,
    pubkey::Pubkey,
};

declare_id!("6rgaSmNYwK87DpaEmj2Ya18gL4S5v4ihNMsYaXdkjwXR");

/// Maximum protocol fee ceiling: 50 bps (0.50%).
pub const MAX_PROTOCOL_FEE_BPS: u8 = 50;

/// Minimum non-recurring slot entitlement payment: 0.20 USDC (6 decimals = 200,000 raw units).
pub const MIN_SLOT_PAYMENT_USDC_RAW: u64 = 200_000;

#[repr(u32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MunaraOtcError {
    InvalidAccountLayout = 1,
    MissingPrincipalSigner = 2,
    SelfTradeProhibited = 3,
    MissingCounterpartySigner = 4,
    InvalidInstructionPayload = 5,
    ZeroSettlementQuantity = 6,
    SellerNetFloorViolated = 7,
    ProtocolFeeCeilingExceeded = 8,
    SlotPaymentBelowMinimum = 9,
}

impl From<MunaraOtcError> for ProgramError {
    fn from(err: MunaraOtcError) -> Self {
        ProgramError::Custom(err as u32)
    }
}

#[cfg(not(feature = "no-entrypoint"))]
entrypoint!(process_instruction);

pub fn process_instruction(
    _program_id: &Pubkey,
    accounts: &[AccountInfo],
    instruction_data: &[u8],
) -> ProgramResult {
    if instruction_data.len() < 18 {
        return Err(MunaraOtcError::InvalidInstructionPayload.into());
    }

    match instruction_data[0] {
        1 => validate_atomic_otc_settlement(accounts, instruction_data),
        2 => validate_slot_entitlement_payment(accounts, instruction_data),
        _ => Err(MunaraOtcError::InvalidInstructionPayload.into()),
    }
}

/// Opcode `0x01`: `ValidateAtomicOtcSettlement`
///
/// Accounts:
/// 0. `[signer, writable]` Seller principal wallet
/// 1. `[signer, writable]` Buyer counterparty wallet (must differ from Seller)
/// 2. `[writable]`         Munara protocol fee treasury
///
/// Instruction payload (34..=42 bytes little-endian):
/// - `[0]`      : `u8`  opcode (`1`)
/// - `[1]`      : `u8`  `applied_fee_bps` (`0..=50`)
/// - `[2..10]`  : `u64` `quantity_raw` (`>= 1`)
/// - `[10..18]` : `u64` `seller_net_raw` (`>= 1`)
/// - `[18..26]` : `u64` `protocol_fee_raw`
/// - `[26..34]` : `u64` `min_seller_net_raw`
/// - `[34..42]` : `u64` `order_nonce` (optional deterministic binding tag)
fn validate_atomic_otc_settlement(
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    if accounts.len() < 3 {
        return Err(MunaraOtcError::InvalidAccountLayout.into());
    }
    if data.len() < 34 {
        return Err(MunaraOtcError::InvalidInstructionPayload.into());
    }

    let account_iter = &mut accounts.iter();
    let seller = next_account_info(account_iter)
        .map_err(|_| ProgramError::from(MunaraOtcError::InvalidAccountLayout))?;
    let buyer = next_account_info(account_iter)
        .map_err(|_| ProgramError::from(MunaraOtcError::InvalidAccountLayout))?;
    let treasury = next_account_info(account_iter)
        .map_err(|_| ProgramError::from(MunaraOtcError::InvalidAccountLayout))?;

    if !seller.is_signer || !seller.is_writable {
        return Err(MunaraOtcError::MissingPrincipalSigner.into());
    }
    if seller.key == buyer.key {
        return Err(MunaraOtcError::SelfTradeProhibited.into());
    }
    if !buyer.is_signer || !buyer.is_writable {
        return Err(MunaraOtcError::MissingCounterpartySigner.into());
    }
    if !treasury.is_writable {
        return Err(MunaraOtcError::InvalidAccountLayout.into());
    }

    let applied_fee_bps = data[1];
    if applied_fee_bps > MAX_PROTOCOL_FEE_BPS {
        return Err(MunaraOtcError::ProtocolFeeCeilingExceeded.into());
    }

    let quantity_raw = read_u64_le(data, 2)?;
    let seller_net_raw = read_u64_le(data, 10)?;
    let protocol_fee_raw = read_u64_le(data, 18)?;
    let min_seller_net_raw = read_u64_le(data, 26)?;

    if quantity_raw == 0 || seller_net_raw == 0 {
        return Err(MunaraOtcError::ZeroSettlementQuantity.into());
    }

    // Invariant 1: Seller net proceeds strictly satisfy seller's private reservation floor.
    if seller_net_raw < min_seller_net_raw {
        return Err(MunaraOtcError::SellerNetFloorViolated.into());
    }

    // Invariant 2: Protocol fee never exceeds 50 bps (0.50%) of gross quote volume.
    let gross_raw = seller_net_raw
        .checked_add(protocol_fee_raw)
        .ok_or(ProgramError::from(MunaraOtcError::ProtocolFeeCeilingExceeded))?;

    let lhs = (protocol_fee_raw as u128) * 10_000u128;
    let rhs = (gross_raw as u128) * (MAX_PROTOCOL_FEE_BPS as u128);
    if lhs > rhs {
        return Err(MunaraOtcError::ProtocolFeeCeilingExceeded.into());
    }

    msg!("MunaraOTC:SettleVerified");
    Ok(())
}

/// Opcode `0x02`: `ValidateSlotEntitlementPayment`
///
/// Accounts:
/// 0. `[signer, writable]` Payer wallet
/// 1. `[writable]`         Munara protocol fee treasury
///
/// Instruction payload (18 bytes little-endian):
/// - `[0]`      : `u8`  opcode (`2`)
/// - `[1]`      : `u8`  `duration_days` (`>= 1`)
/// - `[2..10]`  : `u64` `amount_raw` (`>= 200_000` raw USDC)
/// - `[10..18]` : `u64` `intent_nonce`
fn validate_slot_entitlement_payment(
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    if accounts.len() < 2 {
        return Err(MunaraOtcError::InvalidAccountLayout.into());
    }

    let account_iter = &mut accounts.iter();
    let payer = next_account_info(account_iter)
        .map_err(|_| ProgramError::from(MunaraOtcError::InvalidAccountLayout))?;
    let treasury = next_account_info(account_iter)
        .map_err(|_| ProgramError::from(MunaraOtcError::InvalidAccountLayout))?;

    if !payer.is_signer || !payer.is_writable {
        return Err(MunaraOtcError::MissingPrincipalSigner.into());
    }
    if payer.key == treasury.key {
        return Err(MunaraOtcError::SelfTradeProhibited.into());
    }
    if !treasury.is_writable {
        return Err(MunaraOtcError::InvalidAccountLayout.into());
    }

    let duration_days = data[1];
    if duration_days == 0 {
        return Err(MunaraOtcError::InvalidInstructionPayload.into());
    }

    let amount_raw = read_u64_le(data, 2)?;
    if amount_raw < MIN_SLOT_PAYMENT_USDC_RAW {
        return Err(MunaraOtcError::SlotPaymentBelowMinimum.into());
    }

    msg!("MunaraOTC:SlotVerified");
    Ok(())
}

#[inline]
fn read_u64_le(data: &[u8], offset: usize) -> Result<u64, ProgramError> {
    let slice = data
        .get(offset..offset + 8)
        .ok_or(ProgramError::from(MunaraOtcError::InvalidInstructionPayload))?;
    let bytes: [u8; 8] = slice
        .try_into()
        .map_err(|_| ProgramError::from(MunaraOtcError::InvalidInstructionPayload))?;
    Ok(u64::from_le_bytes(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::rc::Rc;

    fn encode_settle(
        fee_bps: u8,
        qty: u64,
        seller_net: u64,
        fee_raw: u64,
        min_net: u64,
    ) -> Vec<u8> {
        let mut out = Vec::with_capacity(42);
        out.push(1);
        out.push(fee_bps);
        out.extend_from_slice(&qty.to_le_bytes());
        out.extend_from_slice(&seller_net.to_le_bytes());
        out.extend_from_slice(&fee_raw.to_le_bytes());
        out.extend_from_slice(&min_net.to_le_bytes());
        out.extend_from_slice(&1u64.to_le_bytes());
        out
    }

    #[test]
    fn accepts_valid_bilateral_settlement() {
        let k_seller = Pubkey::new_unique();
        let k_buyer = Pubkey::new_unique();
        let k_treasury = Pubkey::new_unique();
        let owner = Pubkey::default();
        let mut l1 = 1_000_000u64;
        let mut l2 = 1_000_000u64;
        let mut l3 = 1_000_000u64;
        let mut d1 = [];
        let mut d2 = [];
        let mut d3 = [];

        let accounts = vec![
            AccountInfo {
                key: &k_seller,
                is_signer: true,
                is_writable: true,
                lamports: Rc::new(RefCell::new(&mut l1)),
                data: Rc::new(RefCell::new(&mut d1)),
                owner: &owner,
                executable: false,
                rent_epoch: 0,
            },
            AccountInfo {
                key: &k_buyer,
                is_signer: true,
                is_writable: true,
                lamports: Rc::new(RefCell::new(&mut l2)),
                data: Rc::new(RefCell::new(&mut d2)),
                owner: &owner,
                executable: false,
                rent_epoch: 0,
            },
            AccountInfo {
                key: &k_treasury,
                is_signer: false,
                is_writable: true,
                lamports: Rc::new(RefCell::new(&mut l3)),
                data: Rc::new(RefCell::new(&mut d3)),
                owner: &owner,
                executable: false,
                rent_epoch: 0,
            },
        ];

        let ix = encode_settle(20, 25_000_000_000, 4_990_000_000, 10_000_000, 4_990_000_000);
        assert!(process_instruction(&id(), &accounts, &ix).is_ok());

        let bad_floor = encode_settle(20, 25_000_000_000, 4_989_999_999, 10_000_000, 4_990_000_000);
        assert_eq!(
            process_instruction(&id(), &accounts, &bad_floor),
            Err(ProgramError::Custom(MunaraOtcError::SellerNetFloorViolated as u32))
        );
    }
}
