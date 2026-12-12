use aiken/collection/list
use aiken/interval
use cardano/address
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use claims
use kroniq/types.{Action, Buy, Cancel, Claim, ListClaim, Payment, Redeem}

const alice = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const bob = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const script = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const maturity = 2000000000000

const principal = 100000000

const price = 90000000

fn reference(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
    output_index: index,
  }
}

fn initial() -> Claim {
  Claim { owner: alice, maturity, principal, listing_price: None, origin: None }
}

fn listed() -> Claim {
  Claim { ..initial(), listing_price: Some(price) }
}

fn continuing(claim: Claim, index: Int) -> Claim {
  Claim { ..claim, origin: Some(reference(index)) }
}

fn output(claim: Claim) -> Output {
  let datum: Data = claim
  Output {
    address: address.from_script(script),
    value: assets.from_lovelace(claim.principal),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn payout(index: Int, amount: Int) -> Output {
  let datum: Data = Payment { claim: reference(index) }
  Output {
    address: address.from_verification_key(alice),
    value: assets.from_lovelace(amount),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn transaction_for(claim: Claim, outputs: List<Output>) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [Input { output_reference: reference(0), output: output(claim) }],
    outputs,
    extra_signatories: [alice, bob],
    validity_range: interval.between(maturity - 10000, maturity - 1),
  }
}

fn accept(claim: Claim, action: Action, tx: Transaction) -> Bool {
  expect claims.claims.spend(Some(claim), action, reference(0), tx)
  True
}

fn buy_tx() -> Transaction {
  transaction_for(
    listed(),
    [output(continuing(Claim { ..initial(), owner: bob }, 0)), payout(0, price)],
  )
}

fn redeem_tx(claim: Claim) -> Transaction {
  Transaction {
    ..transaction_for(claim, [payout(0, claim.principal)]),
    validity_range: interval.after(maturity),
  }
}

test full_listing() {
  accept(
    initial(),
    ListClaim { amount: principal, price },
    transaction_for(initial(), [output(continuing(listed(), 0))]),
  )
}

test partial_listing_in_either_output_order() {
  let listed_part = output(
    continuing(
      Claim { ..initial(), principal: 40000000, listing_price: Some(36000000) },
      0,
    ),
  )
  let retained = output(
    continuing(Claim { ..initial(), principal: 60000000 }, 0),
  )
  list.all(
    [[listed_part, retained], [retained, listed_part]],
    fn(outputs) {
      accept(
        initial(),
        ListClaim { amount: 40000000, price: 36000000 },
        transaction_for(initial(), outputs),
      )
    },
  )
}

test owner_must_authorize_listing() fail {
  accept(
    initial(),
    ListClaim { amount: principal, price },
    Transaction {
      ..transaction_for(initial(), [output(continuing(listed(), 0))]),
      extra_signatories: [bob],
    },
  )
}

test cannot_list_more_than_principal() fail {
  accept(
    initial(),
    ListClaim { amount: principal + 1, price },
    transaction_for(initial(), []),
  )
}

test cannot_list_zero() fail {
  accept(
    initial(),
    ListClaim { amount: 0, price: 1 },
    transaction_for(initial(), []),
  )
}

test price_must_be_positive() fail {
  accept(
    initial(),
    ListClaim { amount: principal, price: 0 },
    transaction_for(initial(), []),
  )
}

test price_must_be_below_principal() fail {
  accept(
    initial(),
    ListClaim { amount: principal, price: principal },
    transaction_for(initial(), []),
  )
}

test cannot_list_an_already_listed_claim() fail {
  accept(
    listed(),
    ListClaim { amount: principal, price },
    transaction_for(listed(), [output(continuing(listed(), 0))]),
  )
}

test split_cannot_drop_retained_principal() fail {
  let part = Claim {
    ..initial(),
    principal: 40000000,
    listing_price: Some(36000000),
  }
  accept(
    initial(),
    ListClaim { amount: 40000000, price: 36000000 },
    transaction_for(initial(), [output(continuing(part, 0))]),
  )
}

test split_cannot_change_maturity() fail {
  let part = Claim {
    ..initial(),
    principal: 40000000,
    listing_price: Some(36000000),
  }
  let retained = Claim {
    ..initial(),
    principal: 60000000,
    maturity: maturity - 1,
  }
  accept(
    initial(),
    ListClaim { amount: 40000000, price: 36000000 },
    transaction_for(
      initial(),
      [output(continuing(part, 0)), output(continuing(retained, 0))],
    ),
  )
}

test purchase() {
  accept(listed(), Buy { buyer: bob }, buy_tx())
}

test purchase_does_not_require_seller_signature() {
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction { ..buy_tx(), extra_signatories: [bob] },
  )
}

test buyer_must_authorize_ownership() fail {
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction { ..buy_tx(), extra_signatories: [alice] },
  )
}

test purchase_at_maturity_fails() fail {
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction { ..buy_tx(), validity_range: interval.after(maturity) },
  )
}

test purchase_crossing_maturity_fails() fail {
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction {
      ..buy_tx(),
      validity_range: interval.between(maturity - 100, maturity + 100),
    },
  )
}

test inclusive_upper_bound_at_maturity_fails() fail {
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction {
      ..buy_tx(),
      validity_range: interval.between(maturity - 100, maturity),
    },
  )
}

test exclusive_upper_bound_at_maturity_succeeds() {
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction {
      ..buy_tx(),
      validity_range: interval.entirely_before(maturity),
    },
  )
}

test unlimited_purchase_interval_fails() fail {
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction { ..buy_tx(), validity_range: interval.everything },
  )
}

test empty_validity_interval_fails() fail {
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction {
      ..buy_tx(),
      validity_range: interval.between(maturity, maturity - 1),
    },
  )
}

test seller_underpayment_fails() fail {
  let tx = buy_tx()
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction {
      ..tx,
      outputs: [
        output(continuing(Claim { ..initial(), owner: bob }, 0)),
        payout(0, price - 1),
      ],
    },
  )
}

test payment_to_wrong_wallet_fails() fail {
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction {
      ..buy_tx(),
      outputs: [
        output(continuing(Claim { ..initial(), owner: bob }, 0)),
        Output {
          ..payout(0, price),
          address: address.from_verification_key(bob),
        },
      ],
    },
  )
}

test untagged_seller_payment_fails() fail {
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction {
      ..buy_tx(),
      outputs: [
        output(continuing(Claim { ..initial(), owner: bob }, 0)),
        Output { ..payout(0, price), datum: NoDatum },
      ],
    },
  )
}

test purchase_cannot_change_owner_to_someone_else() fail {
  accept(
    listed(),
    Buy { buyer: bob },
    transaction_for(
      listed(),
      [output(continuing(initial(), 0)), payout(0, price)],
    ),
  )
}

test purchase_cannot_change_maturity() fail {
  accept(
    listed(),
    Buy { buyer: bob },
    transaction_for(
      listed(),
      [
        output(
          continuing(
            Claim { ..initial(), owner: bob, maturity: maturity - 1 },
            0,
          ),
        ),
        payout(0, price),
      ],
    ),
  )
}

test fees_cannot_reduce_collateral() fail {
  accept(
    listed(),
    Buy { buyer: bob },
    transaction_for(
      listed(),
      [
        Output {
          ..output(continuing(Claim { ..initial(), owner: bob }, 0)),
          value: assets.from_lovelace(principal - 200000),
        },
        payout(0, price),
      ],
    ),
  )
}

test cannot_buy_unlisted_claim() fail {
  accept(
    initial(),
    Buy { buyer: bob },
    transaction_for(
      initial(),
      [
        output(continuing(Claim { ..initial(), owner: bob }, 0)),
        payout(0, price),
      ],
    ),
  )
}

test cancellation_preserves_lock() {
  accept(
    listed(),
    Cancel,
    transaction_for(listed(), [output(continuing(initial(), 0))]),
  )
}

test cancellation_after_maturity() {
  accept(
    listed(),
    Cancel,
    Transaction {
      ..transaction_for(listed(), [output(continuing(initial(), 0))]),
      validity_range: interval.after(maturity),
    },
  )
}

test unauthorized_cancellation_fails() fail {
  accept(
    listed(),
    Cancel,
    Transaction {
      ..transaction_for(listed(), [output(continuing(initial(), 0))]),
      extra_signatories: [bob],
    },
  )
}

test cancellation_cannot_unlock_principal() fail {
  accept(listed(), Cancel, transaction_for(listed(), [payout(0, principal)]))
}

test unlisted_claim_cannot_be_cancelled() fail {
  accept(
    initial(),
    Cancel,
    transaction_for(initial(), [output(continuing(initial(), 0))]),
  )
}

test redemption_at_maturity() {
  accept(initial(), Redeem, redeem_tx(initial()))
}

test redemption_of_listed_claim_at_maturity() {
  accept(listed(), Redeem, redeem_tx(listed()))
}

test early_redemption_fails() fail {
  accept(
    initial(),
    Redeem,
    Transaction {
      ..redeem_tx(initial()),
      validity_range: interval.after(maturity - 1),
    },
  )
}

test redemption_without_lower_bound_fails() fail {
  accept(
    initial(),
    Redeem,
    Transaction { ..redeem_tx(initial()), validity_range: interval.everything },
  )
}

test unauthorized_redemption_fails() fail {
  accept(
    initial(),
    Redeem,
    Transaction { ..redeem_tx(initial()), extra_signatories: [bob] },
  )
}

test redemption_cannot_pay_fees_from_principal() fail {
  accept(
    initial(),
    Redeem,
    Transaction { ..redeem_tx(initial()), outputs: [payout(0, principal - 1)] },
  )
}

test missing_datum_fails() fail {
  expect claims.claims.spend(None, Redeem, reference(0), redeem_tx(initial()))
  True
}

test missing_own_input_fails() fail {
  accept(initial(), Redeem, Transaction { ..redeem_tx(initial()), inputs: [] })
}

test input_collateral_must_equal_datum() fail {
  accept(
    initial(),
    Redeem,
    Transaction {
      ..redeem_tx(initial()),
      inputs: [
        Input {
          output_reference: reference(0),
          output: Output {
            ..output(initial()),
            value: assets.from_lovelace(principal - 1),
          },
        },
      ],
    },
  )
}

test input_must_use_inline_datum() fail {
  accept(
    initial(),
    Redeem,
    Transaction {
      ..redeem_tx(initial()),
      inputs: [
        Input {
          output_reference: reference(0),
          output: Output { ..output(initial()), datum: NoDatum },
        },
      ],
    },
  )
}

test continuation_cannot_move_to_another_script() fail {
  accept(
    listed(),
    Cancel,
    transaction_for(
      listed(),
      [
        Output {
          ..output(continuing(initial(), 0)),
          address: address.from_script(bob),
        },
      ],
    ),
  )
}

test continuation_requires_current_input_tag() fail {
  accept(
    listed(),
    Cancel,
    transaction_for(listed(), [output(continuing(initial(), 1))]),
  )
}

test zero_principal_is_invalid() fail {
  let invalid = Claim { ..initial(), principal: 0 }
  accept(invalid, Redeem, redeem_tx(invalid))
}

test invalid_owner_hash_is_rejected() fail {
  let invalid = Claim { ..initial(), owner: #"aa" }
  accept(invalid, Redeem, redeem_tx(invalid))
}

test extra_tokens_in_claim_are_rejected() fail {
  let value = assets.from_lovelace(principal) |> assets.add(script, #"01", 1)
  accept(
    initial(),
    Redeem,
    Transaction {
      ..redeem_tx(initial()),
      inputs: [
        Input {
          output_reference: reference(0),
          output: Output { ..output(initial()), value },
        },
      ],
    },
  )
}

fn batch_purchase() -> Transaction {
  Transaction {
    ..buy_tx(),
    inputs: [
      Input { output_reference: reference(0), output: output(listed()) },
      Input { output_reference: reference(1), output: output(listed()) },
    ],
    outputs: [
      output(continuing(Claim { ..initial(), owner: bob }, 0)),
      payout(0, price),
      output(continuing(Claim { ..initial(), owner: bob }, 1)),
      payout(1, price),
    ],
  }
}

fn accept_batch(tx: Transaction) -> Bool {
  expect
    claims.claims.spend(Some(listed()), Buy { buyer: bob }, reference(0), tx)
  expect
    claims.claims.spend(Some(listed()), Buy { buyer: bob }, reference(1), tx)
  True
}

test batch_purchase_with_distinct_outputs_succeeds() {
  accept_batch(batch_purchase())
}

test two_claims_cannot_share_one_continuation() fail {
  accept_batch(
    Transaction {
      ..batch_purchase(),
      outputs: [
        output(continuing(Claim { ..initial(), owner: bob }, 0)),
        payout(0, price),
        payout(1, price),
      ],
    },
  )
}

test two_claims_cannot_share_one_seller_payment() fail {
  accept_batch(
    Transaction {
      ..batch_purchase(),
      outputs: [
        output(continuing(Claim { ..initial(), owner: bob }, 0)),
        output(continuing(Claim { ..initial(), owner: bob }, 1)),
        payout(0, price),
      ],
    },
  )
}

test redemptions_cannot_share_one_payout() fail {
  let tx = Transaction {
    ..redeem_tx(initial()),
    inputs: [
      Input { output_reference: reference(0), output: output(initial()) },
      Input { output_reference: reference(1), output: output(initial()) },
    ],
  }
  expect claims.claims.spend(Some(initial()), Redeem, reference(0), tx)
  expect claims.claims.spend(Some(initial()), Redeem, reference(1), tx)
  True
}

test purchased_claim_can_be_resold() {
  let owned = Claim { ..initial(), owner: bob, origin: Some(reference(4)) }
  let sale = Claim {
    ..owned,
    listing_price: Some(price),
    origin: Some(reference(0)),
  }
  accept(
    owned,
    ListClaim { amount: principal, price },
    transaction_for(owned, [output(sale)]),
  )
}

test unrelated_malformed_output_does_not_block_a_purchase() {
  let junk: Data = 42
  let tx = buy_tx()
  accept(
    listed(),
    Buy { buyer: bob },
    Transaction {
      ..tx,
      outputs: [
        Output { ..output(initial()), datum: InlineDatum(junk) },
        ..tx.outputs
      ],
    },
  )
}
