use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{ScriptHash}
use cardano/address.{Credential, Script}
use cardano/assets
use cardano/certificate.{
  AlwaysAbstain, Certificate, DelegateBlockProduction, DelegateBoth,
  DelegateCredential, DelegateVote, RegisterAndDelegateCredential,
  RegisterCredential, StakePoolId,
}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use kroniq/types.{RewardRegistry}

/// One parameterized stake credential per original lock keeps its rewards separate.
validator stake_rewards(
  lock: OutputReference,
  pool: StakePoolId,
  pot_script: ScriptHash,
) {
  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      DelegateCredential { delegate, .. } ->
        when delegate is {
          DelegateBlockProduction { stake_pool } -> stake_pool == pool
          DelegateBoth { stake_pool, delegate_representative } ->
            stake_pool == pool && delegate_representative == AlwaysAbstain
          DelegateVote { delegate_representative } ->
            delegate_representative == AlwaysAbstain
        }
      RegisterAndDelegateCredential { delegate, .. } ->
        when delegate is {
          DelegateBlockProduction { stake_pool } -> stake_pool == pool
          DelegateBoth { stake_pool, delegate_representative } ->
            stake_pool == pool && delegate_representative == AlwaysAbstain
          _ -> False
        }
      _ -> False
    }
  }

  withdraw(_redeemer: Data, account: Credential, tx: Transaction) {
    expect [amount] = pairs.get_all(tx.withdrawals, account)
    let registries = list.filter(
      tx.inputs,
      fn(input) {
        when input.output.datum is {
          InlineDatum(data) ->
            if data is RewardRegistry {
              data.lock == lock && account == Script(data.stake_script) && input.output.address.payment_credential == Script(
                pot_script,
              ) && assets.quantity_of(
                input.output.value,
                data.beacon_policy,
                #"4b524f4e49515f4c4f434b",
              ) == 1
            } else {
              False
            }
          _ -> False
        }
      },
    )
    expect [registry_input] = registries
    expect InlineDatum(registry_data) = registry_input.output.datum
    expect registry: RewardRegistry = registry_data
    let policy = registry.beacon_policy
    let next_registry = RewardRegistry {
      ..registry,
      total_rewards: registry.total_rewards + amount,
    }
    let next_data: Data = next_registry
    let continuations = list.filter(
      tx.outputs,
      fn(output) {
        output.address == registry_input.output.address && assets.quantity_of(
          output.value,
          policy,
          #"4b524f4e49515f4c4f434b",
        ) == 1
      },
    )
    expect [next_output] = continuations
    amount > 0 && next_output.datum == InlineDatum(next_data) && next_output.value == assets.add(
      assets.from_lovelace(
        assets.lovelace_of(registry_input.output.value) + amount,
      ),
      policy,
      #"4b524f4e49515f4c4f434b",
      1,
    )
  }

  else(_) {
    fail
  }
}
