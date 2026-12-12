use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference, TransactionId}

/// Amounts are lovelace; maturity is POSIX milliseconds.
pub type Claim {
  owner: VerificationKeyHash,
  maturity: Int,
  principal: Int,
  listing_price: Option<Int>,
  /// None for a new deposit; Some(consumed reference) on every continuation.
  /// This binds an output to exactly one consumed claim in a batch.
  origin: Option<OutputReference>,
}

/// Inline datum on a seller payment or redemption payout.
pub type Payment {
  claim: OutputReference,
}

/// Future staking claim datum. The existing Claim stays readable by the live app.
pub type StakedClaim {
  lock: OutputReference,
  beacon_policy: PolicyId,
  original_principal: Int,
  owner: VerificationKeyHash,
  maturity: Int,
  principal: Int,
  listing_price: Option<Int>,
  origin: Option<OutputReference>,
}

/// Initial identity record for a lock. Its unique beacon remains at the
/// registry script while claims change hands.
pub type RewardRegistry {
  lock: OutputReference,
  beacon_policy: PolicyId,
  original_principal: Int,
  maturity: Int,
  stake_script: ScriptHash,
  /// A pointer with None was created in the same transaction as this registry UTxO.
  positions: List<RewardPosition>,
  total_rewards: Int,
}

pub type RewardPosition {
  transaction_id: Option<TransactionId>,
  output_index: Int,
  owner: VerificationKeyHash,
  principal: Int,
  listing_price: Option<Int>,
  origin: Option<OutputReference>,
  redeemed: Bool,
  paid_rewards: Int,
}

pub type RegistryAction {
  MoveClaim
  CreditRewards
  PayRewards { position_index: Int }
}

pub type RewardPayment {
  registry: OutputReference,
  position_index: Int,
}

/// Accounting state for one lock after its final reward amount is known.
pub type RewardPot {
  lock: OutputReference,
  original_principal: Int,
  total_rewards: Int,
  remaining_principal: Int,
  remaining_rewards: Int,
  paid_claims: List<OutputReference>,
}

pub type Action {
  ListClaim { amount: Int, price: Int }
  Buy { buyer: VerificationKeyHash }
  Cancel
  Redeem
}
