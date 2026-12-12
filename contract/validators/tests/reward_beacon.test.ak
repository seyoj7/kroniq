use cardano/address
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use kroniq/types.{RewardPosition, RewardRegistry, StakedClaim}
use reward_beacon

const policy = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const pot_script = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const claim_script = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const stake_script = #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"

const owner = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

const beacon_name = #"4b524f4e49515f4c4f434b"

const principal = 100000000

const maturity = 2000000000000

fn lock_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    output_index: 0,
  }
}

fn seed() -> Input {
  Input {
    output_reference: lock_ref(),
    output: Output {
      address: address.from_verification_key(owner),
      value: assets.from_lovelace(principal + 5000000),
      datum: transaction.NoDatum,
      reference_script: None,
    },
  }
}

fn registry() -> Output {
  let datum: Data = RewardRegistry {
    lock: lock_ref(),
    beacon_policy: policy,
    original_principal: principal,
    maturity,
    stake_script,
    positions: initial_positions(),
    total_rewards: 0,
  }
  Output {
    address: address.from_script(pot_script),
    value: assets.add(assets.from_lovelace(2000000), policy, beacon_name, 1),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn initial_positions() -> List<RewardPosition> {
  [
    RewardPosition {
      transaction_id: None,
      output_index: 1,
      owner,
      principal,
      listing_price: None,
      origin: None,
      redeemed: False,
      paid_rewards: 0,
    },
  ]
}

fn claim() -> Output {
  let datum: Data = StakedClaim {
    lock: lock_ref(),
    beacon_policy: policy,
    original_principal: principal,
    owner,
    maturity,
    principal,
    listing_price: None,
    origin: None,
  }
  Output {
    address: address.from_script(claim_script)
      |> address.with_delegation_script(stake_script),
    value: assets.from_lovelace(principal),
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

fn mint_tx() -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [seed()],
    mint: assets.from_asset(policy, beacon_name, 1),
    outputs: [registry(), claim()],
  }
}

fn accept(tx: Transaction) -> Bool {
  reward_beacon.reward_beacon.mint(
    lock_ref(),
    pot_script,
    claim_script,
    stake_script,
    0,
    policy,
    tx,
  )
}

test creates_one_registry_and_staked_claim() {
  accept(mint_tx())
}

test rejects_missing_seed() fail {
  accept(Transaction { ..mint_tx(), inputs: [] })
}

test rejects_extra_beacon_mint() fail {
  accept(
    Transaction { ..mint_tx(), mint: assets.from_asset(policy, beacon_name, 2) },
  )
}

test rejects_another_token_under_same_policy() fail {
  accept(
    Transaction {
      ..mint_tx(),
      mint: assets.add(
        assets.from_asset(policy, beacon_name, 1),
        policy,
        #"01",
        1,
      ),
    },
  )
}

test rejects_registry_with_wrong_lock() fail {
  let datum: Data = RewardRegistry {
    lock: OutputReference { ..lock_ref(), output_index: 1 },
    beacon_policy: policy,
    original_principal: principal,
    maturity,
    stake_script,
    positions: initial_positions(),
    total_rewards: 0,
  }
  accept(
    Transaction {
      ..mint_tx(),
      outputs: [Output { ..registry(), datum: InlineDatum(datum) }, claim()],
    },
  )
}

test rejects_unstaked_claim() fail {
  accept(
    Transaction {
      ..mint_tx(),
      outputs: [
        registry(),
        Output { ..claim(), address: address.from_script(claim_script) },
      ],
    },
  )
}

test rejects_claim_with_changed_maturity() fail {
  let datum: Data = StakedClaim {
    lock: lock_ref(),
    beacon_policy: policy,
    original_principal: principal,
    owner,
    maturity: maturity + 1,
    principal,
    listing_price: None,
    origin: None,
  }
  accept(
    Transaction {
      ..mint_tx(),
      outputs: [registry(), Output { ..claim(), datum: InlineDatum(datum) }],
    },
  )
}

test rejects_extra_assets_in_claim() fail {
  accept(
    Transaction {
      ..mint_tx(),
      outputs: [
        registry(),
        Output {
          ..claim(),
          value: assets.add(assets.from_lovelace(principal), policy, #"02", 1),
        },
      ],
    },
  )
}
