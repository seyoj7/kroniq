use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{ScriptHash}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{PolicyId}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use kroniq/types.{
  CreditRewards, MoveClaim, PayRewards, Payment, RegistryAction, RewardPayment,
  RewardPosition, RewardRegistry, StakedClaim,
}

const beacon_name = #"4b524f4e49515f4c4f434b"

fn position_ref(
  position: RewardPosition,
  registry_ref: OutputReference,
) -> OutputReference {
  OutputReference {
    transaction_id: when position.transaction_id is {
      None -> registry_ref.transaction_id
      Some(id) -> id
    },
    output_index: position.output_index,
  }
}

fn materialize(
  position: RewardPosition,
  registry_ref: OutputReference,
) -> RewardPosition {
  RewardPosition {
    ..position,
    transaction_id: Some(position_ref(position, registry_ref).transaction_id),
  }
}

fn claim_of(
  position: RewardPosition,
  registry: RewardRegistry,
  policy: PolicyId,
) -> StakedClaim {
  StakedClaim {
    lock: registry.lock,
    beacon_policy: policy,
    original_principal: registry.original_principal,
    owner: position.owner,
    maturity: registry.maturity,
    principal: position.principal,
    listing_price: position.listing_price,
    origin: position.origin,
  }
}

fn payment(
  outputs: List<Output>,
  owner: ByteArray,
  amount: Int,
  ref: OutputReference,
) -> Bool {
  let tag: Data = Payment { claim: ref }
  list.any(
    outputs,
    fn(out) {
      out.address.payment_credential == VerificationKey(owner) && out.datum == InlineDatum(
        tag,
      ) && assets.lovelace_of(out.value) >= amount
    },
  )
}

fn before_maturity(tx: Transaction, maturity: Int) -> Bool {
  when tx.validity_range.upper_bound.bound_type is {
    Finite(upper) ->
      upper < maturity || upper == maturity && !tx.validity_range.upper_bound.is_inclusive
    _ -> False
  }
}

fn after_maturity(tx: Transaction, maturity: Int) -> Bool {
  when tx.validity_range.lower_bound.bound_type is {
    Finite(lower) -> lower >= maturity
    _ -> False
  }
}

fn valid_next(
  entry: (Int, Output),
  previous: StakedClaim,
  ref: OutputReference,
  claim_address: Address,
) -> Bool {
  let (_, out) = entry
  when out.datum is {
    InlineDatum(raw) ->
      if raw is StakedClaim {
        raw.origin == Some(ref) && raw.lock == previous.lock && raw.beacon_policy == previous.beacon_policy && raw.original_principal == previous.original_principal && raw.maturity == previous.maturity && raw.principal > 0 && bytearray.length(
          raw.owner,
        ) == 28 && when raw.listing_price is {
          None -> True
          Some(price) -> price > 0 && price < raw.principal
        } && out.address == claim_address && out.value == assets.from_lovelace(
          raw.principal,
        ) && out.reference_script == None
      } else {
        False
      }
    _ -> False
  }
}

fn next_position(entry: (Int, Output)) -> RewardPosition {
  let (index, out) = entry
  expect InlineDatum(data) = out.datum
  expect claim: StakedClaim = data
  RewardPosition {
    transaction_id: None,
    output_index: index,
    owner: claim.owner,
    principal: claim.principal,
    listing_price: claim.listing_price,
    origin: claim.origin,
    redeemed: False,
    paid_rewards: 0,
  }
}

fn move_claim(
  registry: RewardRegistry,
  registry_ref: OutputReference,
  policy: PolicyId,
  claim_script: ScriptHash,
  tx: Transaction,
) -> Option<RewardRegistry> {
  let active = list.filter_map(
    registry.positions,
    fn(position) {
      let ref = position_ref(position, registry_ref)
      if !position.redeemed && list.any(
        tx.inputs,
        fn(input) { input.output_reference == ref },
      ) {
        Some(position)
      } else {
        None
      }
    },
  )
  expect [moving] = active
  let ref = position_ref(moving, registry_ref)
  expect Some(claim_input) = transaction.find_input(tx.inputs, ref)
  let old_claim = claim_of(moving, registry, policy)
  let old_data: Data = old_claim
  expect claim_input.output.datum == InlineDatum(old_data)
  expect claim_input.output.address.payment_credential == Script(claim_script)
  expect claim_input.output.value == assets.from_lovelace(moving.principal)
  expect moving.paid_rewards == 0
  let candidates = list.filter(
    list.indexed_map(tx.outputs, fn(index, out) { (index, out) }),
    fn(entry) {
      let (_, out) = entry
      when out.datum is {
        InlineDatum(data) ->
          if data is StakedClaim {
            data.origin == Some(ref)
          } else {
            False
          }
        _ -> False
      }
    },
  )
  expect
    list.all(
      candidates,
      fn(entry) {
        valid_next(entry, old_claim, ref, claim_input.output.address)
      },
    )
  let owner_signed = list.has(tx.extra_signatories, moving.owner)
  let before = before_maturity(tx, registry.maturity)
  let valid = when candidates is {
    [] ->
      owner_signed && after_maturity(tx, registry.maturity) && payment(
        tx.outputs,
        moving.owner,
        moving.principal,
        ref,
      )
    [one] -> {
      let next = next_position(one)
      if next.owner == moving.owner {
        owner_signed && next.principal == moving.principal && (
          moving.listing_price == None && next.listing_price != None && before || moving.listing_price != None && next.listing_price == None
        )
      } else {
        expect Some(price) = moving.listing_price
        before && next.principal == moving.principal && next.listing_price == None && list.has(
          tx.extra_signatories,
          next.owner,
        ) && payment(tx.outputs, moving.owner, price, ref)
      }
    }
    [first, second] -> {
      let left = next_position(first)
      let right = next_position(second)
      before && owner_signed && moving.listing_price == None && left.owner == moving.owner && right.owner == moving.owner && left.principal + right.principal == moving.principal && (
        left.listing_price != None && right.listing_price == None || left.listing_price == None && right.listing_price != None
      )
    }
    _ -> False
  }
  if !valid {
    None
  } else {
    let replacements = when candidates is {
      [] ->
        [RewardPosition { ..materialize(moving, registry_ref), redeemed: True }]
      _ -> list.map(candidates, next_position)
    }
    let positions = list.flat_map(
      registry.positions,
      fn(position) {
        if position_ref(position, registry_ref) == ref {
          replacements
        } else {
          [materialize(position, registry_ref)]
        }
      },
    )
    Some(RewardRegistry { ..registry, positions })
  }
}

fn entitlement(
  positions: List<RewardPosition>,
  index: Int,
  rewards: Int,
  principal: Int,
) -> Int {
  let others = list.indexed_map(
    positions,
    fn(i, position) {
      if i == index {
        0
      } else {
        rewards * position.principal / principal
      }
    },
  )
  let count = list.length(positions)
  if index == count - 1 {
    rewards - list.foldl(others, 0, fn(amount, total) { total + amount })
  } else {
    expect Some(position) = list.at(positions, index)
    rewards * position.principal / principal
  }
}

validator reward_registry(claim_script: ScriptHash) {
  spend(
    datum: Option<RewardRegistry>,
    action: RegistryAction,
    reference: OutputReference,
    tx: Transaction,
  ) {
    expect Some(registry) = datum
    expect Some(input) = transaction.find_input(tx.inputs, reference)
    let lock = registry.lock
    let policy = registry.beacon_policy
    expect !interval.is_empty(tx.validity_range)
    expect registry.lock == lock
    expect assets.quantity_of(input.output.value, policy, beacon_name) == 1
    let continuations = list.filter(
      tx.outputs,
      fn(out) {
        out.address == input.output.address && assets.quantity_of(
          out.value,
          policy,
          beacon_name,
        ) == 1
      },
    )
    expect [next_output] = continuations
    expect InlineDatum(next_data) = next_output.datum
    expect next: RewardRegistry = next_data
    when action is {
      MoveClaim -> {
        expect Some(expected) = move_claim(
          registry,
          reference,
          policy,
          claim_script,
          tx,
        )
        let next_ada = assets.lovelace_of(next_output.value)
        next == expected && next_ada >= assets.lovelace_of(input.output.value) && next_output.value == assets.add(
          assets.from_lovelace(next_ada),
          policy,
          beacon_name,
          1,
        )
      }
      CreditRewards -> {
        expect [reward] = pairs.get_all(
          tx.withdrawals,
          Script(registry.stake_script),
        )
        let original_ada = assets.lovelace_of(input.output.value)
        and {
          reward > 0,
          next == RewardRegistry {
            ..registry,
            total_rewards: registry.total_rewards + reward,
          },
          next_output.value == assets.add(
            assets.from_lovelace(original_ada + reward),
            policy,
            beacon_name,
            1,
          ),
        }
      }
      PayRewards { position_index } -> {
        expect Some(position) = list.at(registry.positions, position_index)
        let reward = entitlement(
          registry.positions,
          position_index,
          registry.total_rewards,
          registry.original_principal,
        ) - position.paid_rewards
        let updated = list.indexed_map(
          registry.positions,
          fn(index, entry) {
            if index == position_index {
              RewardPosition {
                ..entry,
                paid_rewards: entry.paid_rewards + reward,
              }
            } else {
              entry
            }
          },
        )
        let tag: Data = RewardPayment { registry: reference, position_index }
        let paid = list.any(
          tx.outputs,
          fn(out) {
            out.address.payment_credential == VerificationKey(position.owner) && out.datum == InlineDatum(
              tag,
            ) && assets.lovelace_of(out.value) >= reward
          },
        )
        and {
          position_index >= 0,
          registry.original_principal > 0,
          after_maturity(tx, registry.maturity),
          position.redeemed,
          reward > 0,
          paid,
          next == RewardRegistry { ..registry, positions: updated },
          assets.lovelace_of(next_output.value) >= assets.lovelace_of(
            input.output.value,
          ) - reward,
          next_output.value == assets.add(
            assets.from_lovelace(assets.lovelace_of(next_output.value)),
            policy,
            beacon_name,
            1,
          ),
        }
      }
    }
  }

  else(_) {
    fail
  }
}
