use aiken/collection/list
use aiken/crypto.{ScriptHash}
use aiken/primitive/bytearray
use cardano/address.{Script}
use cardano/assets.{PolicyId}
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use kroniq/types.{RewardPosition, RewardRegistry, StakedClaim}

/// Internal one-shot beacon for the lock registry; users' claims stay tokenless.
/// The lock reference is the seed consumed when the original stake is created.
validator reward_beacon(
  lock: OutputReference,
  pot_script: ScriptHash,
  claim_script: ScriptHash,
  stake_script: ScriptHash,
) {
  mint(_redeemer: Data, policy_id: PolicyId, tx: Transaction) {
    let beacon_name = #"4b524f4e49515f4c4f434b"
    let minted_here = list.filter(
      assets.flatten(tx.mint),
      fn(asset) {
        let (policy, _, _) = asset
        policy == policy_id
      },
    )
    expect [(own_policy, own_name, quantity)] = minted_here
    let registry_outputs = list.filter(
      tx.outputs,
      fn(output) {
        output.address.payment_credential == Script(pot_script) && output.address.stake_credential == None && assets.quantity_of(
          output.value,
          policy_id,
          beacon_name,
        ) == 1
      },
    )
    expect [registry_output] = registry_outputs
    let claim_outputs = list.filter(
      list.indexed_map(tx.outputs, fn(index, output) { (index, output) }),
      fn(entry) {
        let (_, output) = entry
        output.address.payment_credential == Script(claim_script) && output.address.stake_credential == Some(
          address.Inline(Script(stake_script)),
        )
      },
    )
    expect [(claim_index, claim_output)] = claim_outputs
    expect InlineDatum(registry_data) = registry_output.datum
    expect  
        RewardRegistry {
          lock: registry_lock,
          beacon_policy: registry_policy,
          original_principal,
          maturity,
          stake_script: registry_stake_script,
          positions,
          total_rewards,
        }
      = registry_data
    expect InlineDatum(claim_data) = claim_output.datum
    expect  
        StakedClaim {
          lock: claim_lock,
          beacon_policy,
          original_principal: claim_original_principal,
          principal,
          owner: claim_owner,
          maturity: claim_maturity,
          listing_price,
          origin,
        }: StakedClaim
      = claim_data
    list.any(tx.inputs, fn(input) { input.output_reference == lock }) && own_policy == policy_id && own_name == beacon_name && quantity == 1 && registry_lock == lock && registry_policy == policy_id && registry_stake_script == stake_script && claim_lock == lock && beacon_policy == policy_id && original_principal > 0 && principal == original_principal && claim_original_principal == original_principal && bytearray.length(
      claim_owner,
    ) == 28 && maturity > 0 && claim_maturity == maturity && listing_price == None && origin == None && positions == [
      RewardPosition {
        transaction_id: None,
        output_index: claim_index,
        owner: claim_owner,
        principal,
        listing_price: None,
        origin: None,
        redeemed: False,
        paid_rewards: 0,
      },
    ] && total_rewards == 0 && registry_output.value == assets.add(
      assets.from_lovelace(assets.lovelace_of(registry_output.value)),
      policy_id,
      beacon_name,
      1,
    ) && claim_output.value == assets.from_lovelace(principal)
  }

  else(_) {
    fail
  }
}
