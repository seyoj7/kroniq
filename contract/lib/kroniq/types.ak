use aiken/crypto.{VerificationKeyHash}
use cardano/transaction.{OutputReference}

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

pub type Action {
  ListClaim { amount: Int, price: Int }
  Buy { buyer: VerificationKeyHash }
  Cancel
  Redeem
}
