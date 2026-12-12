use aiken/collection/list
use cardano/assets
use cardano/transaction.{InlineDatum, OutputReference, Transaction}
use kroniq/types.{RewardRegistry, StakedClaim}

const beacon_name = #"4b524f4e49515f4c4f434b"

/// A staked claim may move only in a transaction that spends its authentic
/// registry. The registry validator checks the transition and payouts.
validator staked_claims {
  spend(
    datum: Option<StakedClaim>,
    _redeemer: Data,
    reference: OutputReference,
    tx: Transaction,
  ) {
    expect Some(claim) = datum
    let registry_inputs = list.filter(
      tx.inputs,
      fn(input) {
        when input.output.datum is {
          InlineDatum(data) ->
            if data is RewardRegistry {
              data.lock == claim.lock && data.original_principal == claim.original_principal && data.maturity == claim.maturity && assets.quantity_of(
                input.output.value,
                claim.beacon_policy,
                beacon_name,
              ) == 1
            } else {
              False
            }
          _ -> False
        }
      },
    )
    expect [registry_input] = registry_inputs
    expect InlineDatum(registry_data) = registry_input.output.datum
    expect registry: RewardRegistry = registry_data
    list.any(
      registry.positions,
      fn(position) {
        let transaction_id = when position.transaction_id is {
          None -> registry_input.output_reference.transaction_id
          Some(id) -> id
        }
        position.redeemed == False && OutputReference {
          transaction_id,
          output_index: position.output_index,
        } == reference && position.owner == claim.owner && position.principal == claim.principal && position.listing_price == claim.listing_price && position.origin == claim.origin
      },
    )
  }

  else(_) {
    fail
  }
}
