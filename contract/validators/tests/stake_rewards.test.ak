use cardano/address.{Script}
use cardano/assets
use cardano/certificate.{
  AlwaysAbstain, DelegateBlockProduction, DelegateCredential, DelegateVote,
  RegisterAndDelegateCredential,
}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use kroniq/types.{RewardPosition, RewardRegistry}
use stake_rewards

const stake_script = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const pot_script = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const policy = #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const pool = #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd"

const other_pool = #"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"

const beacon = #"4b524f4e49515f4c4f434b"

fn lock_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    output_index: 0,
  }
}

fn registry_ref() -> OutputReference {
  OutputReference { ..lock_ref(), output_index: 1 }
}

fn registry(rewards: Int) -> RewardRegistry {
  RewardRegistry {
    lock: lock_ref(),
    beacon_policy: policy,
    original_principal: 100000000,
    maturity: 2000000000000,
    stake_script,
    positions: [
      RewardPosition {
        transaction_id: None,
        output_index: 2,
        owner: other_pool,
        principal: 100000000,
        listing_price: None,
        origin: None,
        redeemed: False,
        paid_rewards: 0,
      },
    ],
    total_rewards: rewards,
  }
}

fn pot(rewards: Int, ada: Int) -> Output {
  let data: Data = registry(rewards)
  Output {
    address: address.from_script(pot_script),
    value: assets.add(assets.from_lovelace(ada), policy, beacon, 1),
    datum: InlineDatum(data),
    reference_script: None,
  }
}

fn withdrawal_tx(amount: Int) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs: [
      Input { output_reference: registry_ref(), output: pot(0, 2000000) },
    ],
    outputs: [pot(amount, 2000000 + amount)],
    withdrawals: [Pair(Script(stake_script), amount)],
  }
}

fn withdraw(tx: Transaction) -> Bool {
  stake_rewards.stake_rewards.withdraw(
    lock_ref(),
    pool,
    pot_script,
    0,
    Script(stake_script),
    tx,
  )
}

test delegates_to_selected_pool() {
  stake_rewards.stake_rewards.publish(
    lock_ref(),
    pool,
    pot_script,
    0,
    DelegateCredential {
      credential: Script(stake_script),
      delegate: DelegateBlockProduction { stake_pool: pool },
    },
    transaction.placeholder,
  )
}

test registers_and_delegates_to_selected_pool() {
  stake_rewards.stake_rewards.publish(
    lock_ref(),
    pool,
    pot_script,
    0,
    RegisterAndDelegateCredential {
      credential: Script(stake_script),
      delegate: DelegateBlockProduction { stake_pool: pool },
      deposit: 2000000,
    },
    transaction.placeholder,
  )
}

test rejects_other_pool() fail {
  stake_rewards.stake_rewards.publish(
    lock_ref(),
    pool,
    pot_script,
    0,
    DelegateCredential {
      credential: Script(stake_script),
      delegate: DelegateBlockProduction { stake_pool: other_pool },
    },
    transaction.placeholder,
  )
}

test permits_abstain_vote_delegation() {
  stake_rewards.stake_rewards.publish(
    lock_ref(),
    pool,
    pot_script,
    0,
    DelegateCredential {
      credential: Script(stake_script),
      delegate: DelegateVote { delegate_representative: AlwaysAbstain },
    },
    transaction.placeholder,
  )
}

test credits_exact_withdrawal_to_registry() {
  withdraw(withdrawal_tx(3000000))
}

test rejects_underfunded_registry() fail {
  withdraw(
    Transaction { ..withdrawal_tx(3000000), outputs: [pot(3000000, 4000000)] },
  )
}

test rejects_wrong_registry_account() fail {
  let wrong: Data = RewardRegistry { ..registry(0), stake_script: other_pool }
  withdraw(
    Transaction {
      ..withdrawal_tx(3000000),
      inputs: [
        Input {
          output_reference: registry_ref(),
          output: Output { ..pot(0, 2000000), datum: InlineDatum(wrong) },
        },
      ],
    },
  )
}

test rejects_wrong_reward_total() fail {
  withdraw(
    Transaction { ..withdrawal_tx(3000000), outputs: [pot(2000000, 5000000)] },
  )
}
