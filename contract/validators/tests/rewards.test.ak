use cardano/transaction.{OutputReference}
use kroniq/rewards
use kroniq/types.{RewardPot, StakedClaim}

const alice = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const bob = #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

fn reference(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
    output_index: index,
  }
}

fn claim(owner: ByteArray, principal: Int) -> StakedClaim {
  StakedClaim {
    lock: reference(0),
    beacon_policy: #"dddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
    original_principal: 100000000,
    owner,
    maturity: 2000000000000,
    principal,
    listing_price: None,
    origin: None,
  }
}

fn pot(rewards: Int) -> RewardPot {
  RewardPot {
    lock: reference(0),
    original_principal: 100000000,
    total_rewards: rewards,
    remaining_principal: 100000000,
    remaining_rewards: rewards,
    paid_claims: [],
  }
}

test splits_final_reward_60_40() {
  expect Some((alice_reward, after_alice)) = rewards.allocate(
    pot(10000000),
    reference(1),
    claim(alice, 60000000),
  )
  expect Some((bob_reward, final)) = rewards.allocate(
    after_alice,
    reference(2),
    claim(bob, 40000000),
  )
  alice_reward == 6000000 && bob_reward == 4000000 && final.remaining_principal == 0 && final.remaining_rewards == 0
}

test last_claim_gets_rounding_remainder() {
  expect Some((first, after_first)) = rewards.allocate(
    pot(11),
    reference(1),
    claim(alice, 60000000),
  )
  expect Some((last, final)) = rewards.allocate(
    after_first,
    reference(2),
    claim(bob, 40000000),
  )
  first == 6 && last == 5 && final.remaining_rewards == 0
}

test cannot_claim_same_reference_twice() {
  expect Some((_, after_first)) = rewards.allocate(
    pot(10000000),
    reference(1),
    claim(alice, 40000000),
  )
  rewards.allocate(after_first, reference(1), claim(alice, 40000000)) == None
}

test rejects_claim_from_another_lock() {
  let foreign = StakedClaim { ..claim(alice, 40000000), lock: reference(9) }
  rewards.allocate(pot(10000000), reference(1), foreign) == None
}

test rejects_over_allocation() {
  rewards.allocate(pot(10000000), reference(1), claim(alice, 110000000)) == None
}

test rejects_inconsistent_pot_balance() {
  let inconsistent = RewardPot { ..pot(100), remaining_rewards: 101 }
  rewards.allocate(inconsistent, reference(1), claim(alice, 40000000)) == None
}

test rejects_changed_lock_identity() {
  let original = claim(alice, 100000000)
  let moved = StakedClaim { ..original, owner: bob }
  let tampered = StakedClaim { ..original, lock: reference(9) }
  rewards.preserves_lock(original, moved) && !rewards.preserves_lock(
    original,
    tampered,
  )
}
