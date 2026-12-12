use aiken/collection/list
use cardano/transaction.{OutputReference}
use kroniq/types.{RewardPot, StakedClaim}

/// A claim keeps its original lock and denominator through every transfer.
pub fn preserves_lock(previous: StakedClaim, next: StakedClaim) -> Bool {
  previous.lock == next.lock && previous.beacon_policy == next.beacon_policy && previous.original_principal == next.original_principal && previous.maturity == next.maturity
}

/// Allocate final rewards once, with the last share receiving rounding dust.
/// The caller must authenticate the claim against the lock's on-chain registry.
pub fn allocate(
  pot: RewardPot,
  claim_ref: OutputReference,
  claim: StakedClaim,
) -> Option<(Int, RewardPot)> {
  if pot.lock != claim.lock || pot.original_principal <= 0 || pot.total_rewards < 0 || pot.remaining_principal < 0 || pot.remaining_principal > pot.original_principal || pot.remaining_rewards < 0 || pot.remaining_rewards > pot.total_rewards || claim.principal <= 0 || claim.original_principal != pot.original_principal || claim.principal > pot.remaining_principal || list.has(
    pot.paid_claims,
    claim_ref,
  ) {
    None
  } else {
    let share = if claim.principal == pot.remaining_principal {
      pot.remaining_rewards
    } else {
      pot.total_rewards * claim.principal / pot.original_principal
    }
    if share < 0 || share > pot.remaining_rewards {
      None
    } else {
      Some(
        (
          share,
          RewardPot {
            ..pot,
            remaining_principal: pot.remaining_principal - claim.principal,
            remaining_rewards: pot.remaining_rewards - share,
            paid_claims: [claim_ref, ..pot.paid_claims],
          },
        ),
      )
    }
  }
}
