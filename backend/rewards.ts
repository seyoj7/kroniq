import "server-only";
import { serializeRewardAddress } from "@meshsdk/core";
import type { ClaimReference } from "../types/api.ts";
import { ApiError } from "./errors.ts";
import { chain } from "./provider.ts";
import {
  allRegistries,
  currentRegistry,
  verifiedRegistries,
} from "./staked-claims.ts";
import { stakingBase } from "./staking.ts";

export function rewardEntitlement(
  principals: string[],
  index: number,
  total: string,
): bigint {
  const denominator = principals.reduce(
    (sum, value) => sum + BigInt(value),
    0n,
  );
  if (denominator <= 0n || index < 0 || index >= principals.length)
    throw new ApiError(422, "INVALID_REWARDS", "Invalid reward allocation.");
  const rewards = BigInt(total);
  if (index === principals.length - 1)
    return (
      rewards -
      principals
        .slice(0, -1)
        .reduce(
          (sum, value) => sum + (rewards * BigInt(value)) / denominator,
          0n,
        )
    );
  return (rewards * BigInt(principals[index])) / denominator;
}

export async function rewardsPage(owner: string) {
  const base = stakingBase();
  const registries = await verifiedRegistries(
    await allRegistries(base.registryAddress),
    base.registryAddress,
  );
  return {
    positions: registries.flatMap(({ utxo, state }) =>
      state.positions.flatMap((position, index) => {
        if (position.owner !== owner) return [];
        const earned = rewardEntitlement(
          state.positions.map((entry) => entry.principal),
          index,
          state.totalRewards,
        );
        const paid = BigInt(position.paidRewards);
        return [
          {
            lock: state.lock,
            registry: { txHash: utxo.tx_hash, outputIndex: utxo.output_index },
            positionIndex: index,
            principal: position.principal,
            maturity: state.maturity,
            redeemed: position.redeemed,
            earned: earned.toString(),
            paid: paid.toString(),
            claimable:
              position.redeemed && Date.now() >= state.maturity && earned > paid
                ? (earned - paid).toString()
                : "0",
            rewardAddress: serializeRewardAddress(
              state.stakeScript,
              true,
              0,
            ) as string,
          },
        ];
      }),
    ),
    asOf: Date.now(),
  };
}

export async function rewardBalance(ref: ClaimReference) {
  const registry = await currentRegistry(ref);
  const address = serializeRewardAddress(
    registry.state.stakeScript,
    true,
    0,
  ) as string;
  try {
    const account = await chain<{ withdrawable_amount: string }>(
      `/accounts/${address}`,
    );
    return {
      registry,
      rewardAddress: address,
      withdrawable: BigInt(account.withdrawable_amount),
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404)
      return { registry, rewardAddress: address, withdrawable: 0n };
    throw error;
  }
}
