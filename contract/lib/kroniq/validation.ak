use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{Address, VerificationKey}
use cardano/assets
use cardano/transaction.{InlineDatum, Output, OutputReference, Transaction}
use kroniq/types.{Action, Buy, Cancel, Claim, ListClaim, Payment, Redeem}

pub fn valid_claim(claim: Claim, output: Output) -> Bool {
  and {
    bytearray.length(claim.owner) == 28,
    claim.maturity > 0,
    claim.principal > 0,
    output.value == assets.from_lovelace(claim.principal),
    output.reference_script == None,
    when claim.listing_price is {
      None -> True
      Some(price) -> price > 0 && price < claim.principal
    },
  }
}

fn continuations(
  outputs: List<Output>,
  address: Address,
  reference: OutputReference,
) -> List<Output> {
  list.filter(
    outputs,
    fn(output) {
      if output.address == address {
        when output.datum is {
          InlineDatum(raw) ->
            if raw is Claim {
              raw.origin == Some(reference)
            } else {
              False
            }
          _ -> False
        }
      } else {
        False
      }
    },
  )
}

fn matches(output: Output, claim: Claim) -> Bool {
  let datum: Data = claim
  and {
    output.datum == InlineDatum(datum),
    valid_claim(claim, output),
  }
}

fn paid(
  outputs: List<Output>,
  owner: VerificationKeyHash,
  amount: Int,
  reference: OutputReference,
) -> Bool {
  let tag: Data = Payment { claim: reference }
  list.any(
    outputs,
    fn(output) {
      and {
        output.address.payment_credential == VerificationKey(owner),
        output.datum == InlineDatum(tag),
        assets.lovelace_of(output.value) >= amount,
      }
    },
  )
}

/// Each input claims disjoint tagged outputs. Per-input exact conservation
/// therefore implies aggregate conservation, even for identical batched claims.
pub fn transition(
  claim: Claim,
  action: Action,
  reference: OutputReference,
  input: Output,
  tx: Transaction,
) -> Bool {
  let original: Data = claim
  expect input.datum == InlineDatum(original)
  expect valid_claim(claim, input)
  expect !interval.is_empty(tx.validity_range)
  let next = continuations(tx.outputs, input.address, reference)
  let base = Claim { ..claim, origin: Some(reference) }
  let signed = list.has(tx.extra_signatories, claim.owner)
  // Includes an exclusive upper bound equal to maturity, but not an inclusive one.
  let before_maturity = when tx.validity_range.upper_bound.bound_type is {
    Finite(upper) ->
      upper < claim.maturity || upper == claim.maturity && !tx.validity_range.upper_bound.is_inclusive
    _ -> False
  }

  when action is {
    ListClaim { amount, price } -> {
      expect signed && before_maturity
      expect claim.listing_price == None
      expect amount > 0 && amount <= claim.principal
      expect price > 0 && price < amount
      let listed = Claim {
        ..base,
        principal: amount,
        listing_price: Some(price),
      }
      if amount == claim.principal {
        expect [output] = next
        matches(output, listed)
      } else {
        expect [first, second] = next
        let retained = Claim { ..base, principal: claim.principal - amount }
        or {
          matches(first, listed) && matches(second, retained),
          matches(second, listed) && matches(first, retained),
        }
      }
    }
    Buy { buyer } -> {
      expect Some(price) = claim.listing_price
      expect [output] = next
      and {
        before_maturity,
        list.has(tx.extra_signatories, buyer),
        matches(output, Claim { ..base, owner: buyer, listing_price: None }),
        paid(tx.outputs, claim.owner, price, reference),
      }
    }
    Cancel -> {
      expect Some(_) = claim.listing_price
      expect [output] = next
      and {
        signed,
        matches(output, Claim { ..base, listing_price: None }),
      }
    }
    Redeem -> and {
        signed,
        next == [],
        when tx.validity_range.lower_bound.bound_type is {
          Finite(lower) -> lower >= claim.maturity
          _ -> False
        },
        paid(tx.outputs, claim.owner, claim.principal, reference),
      }
  }
}
