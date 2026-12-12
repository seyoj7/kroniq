use aiken/interval
use cardano/address.{Script}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use kroniq/types.{
  CreditRewards, MoveClaim, PayRewards, Payment, RegistryAction, RewardPayment,
  RewardPosition, RewardRegistry, StakedClaim,
}
use reward_registry

const policy = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const pot_script = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const claim_script = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const stake_script = #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"

const alice = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

const bob = #"ffffffffffffffffffffffffffffffffffffffffffffffffffffffff"

const beacon = #"4b524f4e49515f4c4f434b"

const maturity = 2000000000000

const principal = 100000000

fn ref(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"abababababababababababababababababababababababababababababababab",
    output_index: index,
  }
}

fn position() -> RewardPosition {
  RewardPosition {
    transaction_id: None,
    output_index: 1,
    owner: alice,
    principal,
    listing_price: None,
    origin: None,
    redeemed: False,
    paid_rewards: 0,
  }
}

fn registry() -> RewardRegistry {
  RewardRegistry {
    lock: ref(9),
    beacon_policy: policy,
    original_principal: principal,
    maturity,
    stake_script,
    positions: [position()],
    total_rewards: 0,
  }
}

fn pot(state: RewardRegistry, lovelace: Int) -> Output {
  let datum: Data = state
  Output {
    address: address.from_script(pot_script),
    value: assets.add(assets.from_lovelace(lovelace), policy, beacon, 1),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn claim(
  owner: ByteArray,
  listing_price: Option<Int>,
  origin: Option<OutputReference>,
) -> StakedClaim {
  StakedClaim {
    lock: ref(9),
    beacon_policy: policy,
    original_principal: principal,
    owner,
    maturity,
    principal,
    listing_price,
    origin,
  }
}

fn claim_output(state: StakedClaim) -> Output {
  let datum: Data = state
  Output {
    address: address.from_script(claim_script)
      |> address.with_delegation_script(stake_script),
    value: assets.from_lovelace(state.principal),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn input_state(state: RewardRegistry, claim_state: StakedClaim) -> List<Input> {
  [
    Input { output_reference: ref(0), output: pot(state, 2000000) },
    Input { output_reference: ref(1), output: claim_output(claim_state) },
  ]
}

fn pay(owner: ByteArray, amount: Int, tag: Data) -> Output {
  Output {
    address: address.from_verification_key(owner),
    value: assets.from_lovelace(amount),
    datum: InlineDatum(tag),
    reference_script: None,
  }
}

fn accept(
  state: RewardRegistry,
  action: RegistryAction,
  tx: Transaction,
) -> Bool {
  reward_registry.reward_registry.spend(
    claim_script,
    Some(state),
    action,
    ref(0),
    tx,
  )
}

fn list_tx() -> Transaction {
  let next = RewardRegistry {
    ..registry(),
    positions: [
      RewardPosition {
        ..position(),
        listing_price: Some(90000000),
        origin: Some(ref(1)),
      },
    ],
  }
  Transaction {
    ..transaction.placeholder,
    inputs: input_state(registry(), claim(alice, None, None)),
    outputs: [
      pot(next, 2000000),
      claim_output(claim(alice, Some(90000000), Some(ref(1)))),
    ],
    extra_signatories: [alice],
    validity_range: interval.between(maturity - 10000, maturity - 1),
  }
}

test lists_claim_and_updates_registry() {
  accept(registry(), MoveClaim, list_tx())
}

test rejects_listing_without_owner_signature() fail {
  accept(
    registry(),
    MoveClaim,
    Transaction { ..list_tx(), extra_signatories: [] },
  )
}

test rejects_diverted_registry_value() fail {
  let next = RewardRegistry {
    ..registry(),
    positions: [
      RewardPosition {
        ..position(),
        listing_price: Some(90000000),
        origin: Some(ref(1)),
      },
    ],
  }
  accept(
    registry(),
    MoveClaim,
    Transaction {
      ..list_tx(),
      outputs: [
        pot(next, 1000000),
        claim_output(claim(alice, Some(90000000), Some(ref(1)))),
      ],
    },
  )
}

test partial_listing_preserves_both_reward_shares() {
  let listed = StakedClaim {
    ..claim(alice, None, Some(ref(1))),
    principal: 60000000,
    listing_price: Some(50000000),
  }
  let retained = StakedClaim {
    ..claim(alice, None, Some(ref(1))),
    principal: 40000000,
  }
  let next = RewardRegistry {
    ..registry(),
    positions: [
      RewardPosition {
        ..position(),
        output_index: 1,
        principal: 60000000,
        listing_price: Some(50000000),
        origin: Some(ref(1)),
      },
      RewardPosition {
        ..position(),
        output_index: 2,
        principal: 40000000,
        origin: Some(ref(1)),
      },
    ],
  }
  accept(
    registry(),
    MoveClaim,
    Transaction {
      ..transaction.placeholder,
      inputs: input_state(registry(), claim(alice, None, None)),
      outputs: [
        pot(next, 2000000),
        claim_output(listed),
        claim_output(retained),
      ],
      extra_signatories: [alice],
      validity_range: interval.between(maturity - 10000, maturity - 1),
    },
  )
}

test late_buyer_takes_entire_reward_share() {
  let listed_position = RewardPosition {
    ..position(),
    listing_price: Some(90000000),
  }
  let state = RewardRegistry {
    ..registry(),
    positions: [listed_position],
    total_rewards: 3000000,
  }
  let bought = RewardPosition { ..position(), owner: bob, origin: Some(ref(1)) }
  let next = RewardRegistry { ..state, positions: [bought] }
  let tag: Data = Payment { claim: ref(1) }
  accept(
    state,
    MoveClaim,
    Transaction {
      ..transaction.placeholder,
      inputs: [
        Input { output_reference: ref(0), output: pot(state, 5000000) },
        Input {
          output_reference: ref(1),
          output: claim_output(claim(alice, Some(90000000), None)),
        },
      ],
      outputs: [
        pot(next, 5000000),
        claim_output(claim(bob, None, Some(ref(1)))),
        pay(alice, 90000000, tag),
      ],
      extra_signatories: [bob],
      validity_range: interval.between(maturity - 10000, maturity - 1),
    },
  )
}

test credits_real_staking_withdrawal() {
  let next = RewardRegistry { ..registry(), total_rewards: 3000000 }
  accept(
    registry(),
    CreditRewards,
    Transaction {
      ..transaction.placeholder,
      inputs: [
        Input { output_reference: ref(0), output: pot(registry(), 2000000) },
      ],
      outputs: [pot(next, 5000000)],
      withdrawals: [Pair(Script(stake_script), 3000000)],
    },
  )
}

test rejects_credit_without_staking_withdrawal() fail {
  let next = RewardRegistry { ..registry(), total_rewards: 3000000 }
  accept(
    registry(),
    CreditRewards,
    Transaction {
      ..transaction.placeholder,
      inputs: [
        Input { output_reference: ref(0), output: pot(registry(), 2000000) },
      ],
      outputs: [pot(next, 5000000)],
    },
  )
}

fn redeemed() -> RewardRegistry {
  RewardRegistry {
    ..registry(),
    positions: [
      RewardPosition {
        ..position(),
        transaction_id: Some(ref(0).transaction_id),
        redeemed: True,
      },
    ],
    total_rewards: 3000000,
  }
}

test redeems_principal_but_keeps_reward_entitlement() {
  let next = RewardRegistry {
    ..registry(),
    positions: [
      RewardPosition {
        ..position(),
        transaction_id: Some(ref(0).transaction_id),
        redeemed: True,
      },
    ],
  }
  let tag: Data = Payment { claim: ref(1) }
  accept(
    registry(),
    MoveClaim,
    Transaction {
      ..transaction.placeholder,
      inputs: input_state(registry(), claim(alice, None, None)),
      outputs: [pot(next, 2000000), pay(alice, principal, tag)],
      extra_signatories: [alice],
      validity_range: interval.after(maturity),
    },
  )
}

test pays_delayed_rewards_to_frozen_owner() {
  let state = redeemed()
  let next = RewardRegistry {
    ..state,
    positions: [
      RewardPosition {
        ..position(),
        transaction_id: Some(ref(0).transaction_id),
        redeemed: True,
        paid_rewards: 3000000,
      },
    ],
  }
  let tag: Data = RewardPayment { registry: ref(0), position_index: 0 }
  accept(
    state,
    PayRewards { position_index: 0 },
    Transaction {
      ..transaction.placeholder,
      inputs: [Input { output_reference: ref(0), output: pot(state, 5000000) }],
      outputs: [pot(next, 2000000), pay(alice, 3000000, tag)],
      validity_range: interval.after(maturity),
    },
  )
}

test rejects_duplicate_reward_payout() fail {
  let state = RewardRegistry {
    ..redeemed(),
    positions: [
      RewardPosition {
        ..position(),
        transaction_id: Some(ref(0).transaction_id),
        redeemed: True,
        paid_rewards: 3000000,
      },
    ],
  }
  let tag: Data = RewardPayment { registry: ref(0), position_index: 0 }
  accept(
    state,
    PayRewards { position_index: 0 },
    Transaction {
      ..transaction.placeholder,
      inputs: [Input { output_reference: ref(0), output: pot(state, 2000000) }],
      outputs: [pot(state, 2000000), pay(alice, 3000000, tag)],
      validity_range: interval.after(maturity),
    },
  )
}
