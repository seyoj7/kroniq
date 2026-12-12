import "server-only";
import {
  deserializePoolId,
  resolveScriptHash,
  serializeRewardAddress,
} from "@meshsdk/core";
import type { Claim, ClaimReference } from "../types/api.ts";
import {
  addressOutputs,
  addressPage,
  chain,
  type ChainOutput,
} from "./provider.ts";
import { ApiError } from "./errors.ts";
import {
  BEACON_NAME,
  decodeRegistry,
  decodeStakedClaim,
  stakingBase,
  stakingIdentity,
  stakingScriptFor,
  type RegistryState,
} from "./staking.ts";

export type Registered = { utxo: ChainOutput; state: RegistryState };

export function registered(
  utxo: ChainOutput,
  registryAddress: string,
): Registered | null {
  if (
    utxo.address !== registryAddress ||
    !utxo.inline_datum ||
    utxo.reference_script_hash
  )
    return null;
  try {
    const state = decodeRegistry(utxo.inline_datum);
    const identity = stakingIdentity(state.lock, state.stakeScript);
    if (identity.beaconPolicy !== state.beaconPolicy) return null;
    if (
      !utxo.amount.some(
        (asset) =>
          asset.unit === state.beaconPolicy + BEACON_NAME &&
          asset.quantity === "1",
      )
    )
      return null;
    if (
      state.positions.reduce(
        (sum, item) => sum + BigInt(item.principal),
        0n,
      ) !== BigInt(state.originalPrincipal)
    )
      return null;
    if (
      BigInt(state.totalRewards) < 0n ||
      state.positions.some((item) => BigInt(item.paidRewards) < 0n)
    )
      return null;
    return { utxo, state };
  } catch {
    return null;
  }
}

export async function verifiedRegistered(
  utxo: ChainOutput,
  registryAddress: string,
): Promise<Registered | null> {
  const item = registered(utxo, registryAddress);
  if (!item) return null;
  const address = serializeRewardAddress(
    item.state.stakeScript,
    true,
    0,
  ) as string;
  try {
    const account = await chain<{ pool_id: string | null }>(
      `/accounts/${address}`,
    );
    let poolId = account.pool_id;
    if (!poolId) {
      const delegations = await chain<{ pool_id: string }[]>(
        `/accounts/${address}/delegations?count=1&order=desc`,
      );
      poolId = delegations[0]?.pool_id ?? null;
    }
    if (!poolId) return null;
    const poolHash = deserializePoolId(poolId);
    const script = stakingScriptFor(item.state.lock, poolHash);
    return resolveScriptHash(script.code, "V3") === item.state.stakeScript
      ? item
      : null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function verifiedRegistries(
  outputs: ChainOutput[],
  address: string,
): Promise<Registered[]> {
  const items = await Promise.all(
    outputs.map((item) => verifiedRegistered(item, address)),
  );
  return items.filter((item): item is Registered => item !== null);
}

function claimFromChain(
  utxo: ChainOutput,
  registries: Registered[],
  now: number,
): Claim | null {
  if (
    !utxo.inline_datum ||
    utxo.reference_script_hash ||
    utxo.amount.length !== 1 ||
    utxo.amount[0].unit !== "lovelace"
  )
    return null;
  try {
    const claim = decodeStakedClaim(utxo.inline_datum);
    const matching = registries.find(
      ({ state }) =>
        state.beaconPolicy === claim.beaconPolicy &&
        state.lock.txHash === claim.lock.txHash &&
        state.lock.outputIndex === claim.lock.outputIndex &&
        state.originalPrincipal === claim.originalPrincipal &&
        state.maturity === claim.maturity,
    );
    if (!matching || utxo.amount[0].quantity !== claim.principal) return null;
    const identity = stakingIdentity(claim.lock, matching.state.stakeScript);
    if (utxo.address !== identity.claimAddress) return null;
    const positionIndex = matching.state.positions.findIndex(
      (position) =>
        !position.redeemed &&
        (position.transactionId ?? matching.utxo.tx_hash) === utxo.tx_hash &&
        position.outputIndex === utxo.output_index &&
        position.owner === claim.owner &&
        position.principal === claim.principal &&
        position.listingPrice === claim.listingPrice &&
        (position.origin?.txHash ?? null) === (claim.origin?.txHash ?? null) &&
        (position.origin?.outputIndex ?? null) ===
          (claim.origin?.outputIndex ?? null),
    );
    if (positionIndex < 0) return null;
    const shares = matching.state.positions;
    const total = BigInt(matching.state.totalRewards);
    const denominator = BigInt(matching.state.originalPrincipal);
    const accrued =
      positionIndex === shares.length - 1
        ? total -
          shares
            .slice(0, -1)
            .reduce(
              (sum, share) =>
                sum + (total * BigInt(share.principal)) / denominator,
              0n,
            )
        : (total * BigInt(claim.principal)) / denominator;
    return {
      txHash: utxo.tx_hash,
      outputIndex: utxo.output_index,
      owner: claim.owner,
      maturity: claim.maturity,
      principal: claim.principal,
      listingPrice: claim.listingPrice,
      origin: claim.origin,
      status:
        claim.maturity <= now
          ? "matured"
          : claim.listingPrice
            ? "listed"
            : "unlisted",
      staking: {
        lock: claim.lock,
        originalPrincipal: claim.originalPrincipal,
        accruedRewards: accrued.toString(),
        registry: {
          txHash: matching.utxo.tx_hash,
          outputIndex: matching.utxo.output_index,
        },
        positionIndex,
      },
    };
  } catch {
    return null;
  }
}

export async function stakedClaimsPage(page: number, now = Date.now()) {
  const base = stakingBase();
  const registries = await verifiedRegistries(
    await allRegistries(base.registryAddress),
    base.registryAddress,
  );
  const outputs = await Promise.all(
    registries.map(({ state }) =>
      addressOutputs(
        stakingIdentity(state.lock, state.stakeScript).claimAddress,
      ),
    ),
  );
  const claims = outputs
    .flat()
    .map((utxo) => claimFromChain(utxo, registries, now))
    .filter((item): item is Claim => item !== null);
  const start = (page - 1) * 100;
  return {
    claims: claims.slice(start, start + 100),
    rawCount: Math.min(100, Math.max(0, claims.length - start)),
  };
}

export async function allRegistries(address: string) {
  const outputs: ChainOutput[] = [];
  for (let page = 1; page <= 20; page++) {
    const batch = await addressPage(address, page);
    outputs.push(...batch);
    if (batch.length < 100) return outputs;
  }
  throw new ApiError(
    422,
    "TOO_MANY_REGISTRIES",
    "The registry index exceeds the supported size.",
  );
}

export async function currentRegistry(
  ref: ClaimReference,
): Promise<Registered> {
  const base = stakingBase();
  const found = (await allRegistries(base.registryAddress)).find(
    (item) =>
      item.tx_hash === ref.txHash && item.output_index === ref.outputIndex,
  );
  const result =
    found && (await verifiedRegistered(found, base.registryAddress));
  if (!result)
    throw new ApiError(
      409,
      "REGISTRY_UNAVAILABLE",
      "The reward registry has changed. Refresh and try again.",
    );
  return result;
}

export async function currentStakedClaim(ref: ClaimReference) {
  const base = stakingBase();
  const registries = await verifiedRegistries(
    await allRegistries(base.registryAddress),
    base.registryAddress,
  );
  for (const registry of registries) {
    if (
      !registry.state.positions.some(
        (position) =>
          !position.redeemed &&
          (position.transactionId ?? registry.utxo.tx_hash) === ref.txHash &&
          position.outputIndex === ref.outputIndex,
      )
    )
      continue;
    const address = stakingIdentity(
      registry.state.lock,
      registry.state.stakeScript,
    ).claimAddress;
    const outputs = await addressOutputs(address);
    const utxo = outputs.find(
      (item) =>
        item.tx_hash === ref.txHash && item.output_index === ref.outputIndex,
    );
    if (utxo) {
      const claim = claimFromChain(utxo, registries, Date.now());
      if (claim)
        return {
          utxo,
          claim,
          registry: registries.find(
            (item) =>
              item.utxo.tx_hash === claim.staking?.registry.txHash &&
              item.utxo.output_index === claim.staking?.registry.outputIndex,
          )!,
        };
      break;
    }
  }
  throw new ApiError(
    409,
    "CLAIM_UNAVAILABLE",
    "The staked claim is spent or no longer available.",
  );
}
