import "server-only";
import {
  certificate,
  core,
  deserializePoolId,
  guard,
  mConStr0,
  mConStr1,
  mConStr2,
  minCoin,
  mint,
  output,
  resolveScriptHash,
  spend,
  TxBuilder,
  validity,
  withdrawal,
} from "@meshsdk/core";
import type { Protocol, UTxO, TxPart } from "@meshsdk/core";
import type { BuildRequest, ClaimReference } from "../types/api.ts";
import { paymentData, refData, walletAddress } from "./data.ts";
import { ApiError, requireValue } from "./errors.ts";
import { chain, meshProvider, meshUtxo } from "./provider.ts";
import { currentRegistry, currentStakedClaim } from "./staked-claims.ts";
import { rewardBalance, rewardEntitlement } from "./rewards.ts";
import {
  initialRegistry,
  registryData,
  stakedClaimData,
  stakingIdentity,
  stakingScripts,
  stakingScriptFor,
  type StakedPosition,
  type RegistryState,
} from "./staking.ts";

function registryOutput(
  address: string,
  beaconUnit: string,
  datum: ReturnType<typeof registryData>,
  params: Pick<Protocol, "coinsPerUtxoSize">,
) {
  let lovelace = 2000000n;
  const make = () =>
    output({
      address,
      value: { lovelace, [beaconUnit]: 1n },
      datum: { type: "inline", data: datum },
      label: "kroniq-registry",
    });
  for (let attempt = 0; attempt < 5; attempt++) {
    const part = make();
    const minimum = minCoin(part, params);
    if (lovelace >= minimum) return part;
    lovelace = minimum;
  }
  throw new ApiError(
    422,
    "REGISTRY_TOO_SMALL",
    "Registry output needs more ADA.",
  );
}

export async function buildStakedLock(
  request: BuildRequest,
  payerInputs: UTxO[],
) {
  const now = Date.now();
  requireValue(
    request.principal && request.maturity && request.maturity > now + 60000,
    "Choose a maturity at least one minute in the future.",
  );
  const { owner } = walletAddress(request.changeAddress);
  const seed = payerInputs[0];
  const lock = {
    txHash: seed.input.txHash,
    outputIndex: seed.input.outputIndex,
  };
  const scripts = stakingScripts(lock);
  const state = initialRegistry(
    lock,
    owner,
    request.principal,
    request.maturity,
    scripts.beaconPolicy,
    scripts.stakeHash,
  );
  const provider = meshProvider();
  try {
    // Reject stale or mistyped pool IDs before a user locks funds and pays a stake deposit.
    await chain(`/pools/${scripts.pool.id}`);
    const params = await provider.fetchProtocolParameters();
    const registry = registryOutput(
      scripts.registryAddress,
      scripts.beaconUnit,
      registryData(state),
      params,
    );
    const claim = output({
      address: scripts.claimAddress,
      value: { lovelace: BigInt(request.principal) },
      datum: {
        type: "inline",
        data: stakedClaimData(state, state.positions[0]),
      },
      label: "kroniq-staked-claim",
    });
    const minimum = minCoin(claim, params);
    if (BigInt(request.principal) < minimum)
      throw new ApiError(
        422,
        "CLAIM_TOO_SMALL",
        `Stake at least ${minimum} lovelace.`,
      );
    const until = Math.min(now + 300000, request.maturity);
    const parts: TxPart[] = [
      registry,
      claim,
      spend.pubKey({ utxo: seed }),
      mint.plutus({
        script: scripts.beaconScript,
        assets: { ["" + scripts.beaconUnit.slice(56)]: 1n },
        redeemer: { data: 0 },
      }),
      certificate.stakeVoteRegistrationAndDelegation({
        stake: scripts.rewardAddress,
        pool: scripts.pool.id,
        drep: "alwaysAbstain",
        deposit: BigInt(params.keyDeposit),
        witness: { plutus: scripts.stakeScript, redeemer: { data: 0 } },
      }),
      guard.pubKey({ keyHash: owner }),
      validity({ until }),
    ];
    const builder = new TxBuilder({
      network: "preprod",
      provider,
      evaluator: provider,
      params,
    });
    const built = await builder.build(parts, {
      payer: { changeAddress: request.changeAddress, utxos: payerInputs },
    });
    if (
      built.outputs[0]?.label !== "kroniq-registry" ||
      built.outputs[1]?.label !== "kroniq-staked-claim"
    )
      throw new ApiError(
        422,
        "OUTPUT_ORDER",
        "The wallet builder changed the registry output order.",
      );
    return {
      unsignedTx: built.tx,
      txHash: built.txHash,
      fee: built.fee.toString(),
      expiresAt: until,
      requiredSigner: owner,
      action: "stake" as const,
      outputs: built.outputs.map((item) => ({
        address: item.address,
        lovelace: (item.value.lovelace ?? 0n).toString(),
        label: item.label ?? null,
      })),
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      422,
      "BUILD_FAILED",
      "Staked lock construction or script evaluation failed. Refresh your wallet and try again.",
    );
  }
}

function sameRef(left: ClaimReference, right: ClaimReference) {
  return left.txHash === right.txHash && left.outputIndex === right.outputIndex;
}

function currentPosition(
  state: RegistryState,
  index: number,
  registryTx: string,
) {
  const position = state.positions[index];
  if (!position || position.redeemed)
    throw new ApiError(
      409,
      "POSITION_UNAVAILABLE",
      "The reward position is unavailable.",
    );
  return {
    position,
    reference: {
      txHash: position.transactionId ?? registryTx,
      outputIndex: position.outputIndex,
    },
  };
}

export async function buildStakedTransition(
  request: BuildRequest,
  payerInputs: UTxO[],
) {
  requireValue(
    request.claim && request.action !== "lock" && request.action !== "stake",
    "Choose a staked claim action.",
  );
  const { utxo, claim, registry } = await currentStakedClaim(request.claim);
  const staking = claim.staking!;
  const state = registry.state;
  const identity = stakingIdentity(state.lock, state.stakeScript);
  const { owner: signer } = walletAddress(request.changeAddress);
  const { position, reference } = currentPosition(
    state,
    staking.positionIndex,
    registry.utxo.tx_hash,
  );
  requireValue(sameRef(reference, request.claim), "Claim reference mismatch.");
  const now = Date.now();
  const before = claim.maturity > now;
  let from: number | undefined;
  let until = now + 300000;
  let replacements: StakedPosition[] = [];
  let payment: { owner: string; amount: string } | null = null;
  const nextBase = {
    ...position,
    transactionId: null,
    origin: request.claim,
    paidRewards: "0",
  };
  if (request.action !== "buy" && signer !== claim.owner)
    throw new ApiError(403, "NOT_OWNER", "This wallet does not own the claim.");
  if (request.action === "list") {
    requireValue(
      before && claim.listingPrice === null,
      "The claim must be unlisted and before maturity.",
    );
    const amount = BigInt(request.amount!);
    const price = BigInt(request.price!);
    requireValue(
      amount > 0n &&
        amount <= BigInt(claim.principal) &&
        price > 0n &&
        price < amount,
      "Invalid listing amount or price.",
    );
    until = Math.min(until, claim.maturity);
    replacements = [
      {
        ...nextBase,
        outputIndex: 1,
        principal: amount.toString(),
        listingPrice: price.toString(),
      },
    ];
    const remainder = BigInt(claim.principal) - amount;
    if (remainder > 0n)
      replacements.push({
        ...nextBase,
        outputIndex: 2,
        principal: remainder.toString(),
        listingPrice: null,
      });
  } else if (request.action === "buy") {
    requireValue(
      before && claim.listingPrice !== null,
      "This claim is not available for purchase.",
    );
    until = Math.min(until, claim.maturity);
    replacements = [
      { ...nextBase, owner: signer, outputIndex: 1, listingPrice: null },
    ];
    payment = { owner: claim.owner, amount: claim.listingPrice };
  } else if (request.action === "cancel") {
    requireValue(claim.listingPrice !== null, "This claim is not listed.");
    replacements = [{ ...nextBase, outputIndex: 1, listingPrice: null }];
  } else if (request.action === "redeem") {
    requireValue(!before, "The claim has not matured yet.");
    from = claim.maturity;
    replacements = [
      {
        ...position,
        transactionId: position.transactionId ?? registry.utxo.tx_hash,
        redeemed: true,
      },
    ];
    payment = { owner: claim.owner, amount: claim.principal };
  } else
    throw new ApiError(
      400,
      "INVALID_ACTION",
      "Unsupported staked claim action.",
    );
  const nextState: RegistryState = {
    ...state,
    positions: state.positions.flatMap((entry, index) =>
      index === staking.positionIndex
        ? replacements
        : [
            {
              ...entry,
              transactionId: entry.transactionId ?? registry.utxo.tx_hash,
            },
          ],
    ),
  };
  const provider = meshProvider();
  try {
    const params = await provider.fetchProtocolParameters();
    const oldAda = BigInt(
      registry.utxo.amount.find((asset) => asset.unit === "lovelace")
        ?.quantity ?? "0",
    );
    let registryAda = oldAda;
    const makeRegistry = () =>
      output({
        address: identity.registryAddress,
        value: { lovelace: registryAda, [identity.beaconUnit]: 1n },
        datum: { type: "inline", data: registryData(nextState) },
        label: "kroniq-registry",
      });
    for (let attempt = 0; attempt < 5; attempt++) {
      const required = minCoin(makeRegistry(), params);
      if (registryAda >= required) break;
      registryAda = required;
    }
    const parts: TxPart[] = [makeRegistry()];
    const outgoing = request.action === "redeem" ? [] : replacements;
    for (const [index, next] of outgoing.entries()) {
      const part = output({
        address: identity.claimAddress,
        value: { lovelace: BigInt(next.principal) },
        datum: { type: "inline", data: stakedClaimData(nextState, next) },
        label: `kroniq-staked-claim-${index}`,
      });
      const minimum = minCoin(part, params);
      if (BigInt(next.principal) < minimum)
        throw new ApiError(
          422,
          "CLAIM_TOO_SMALL",
          `A claim output needs at least ${minimum} lovelace.`,
        );
      parts.push(part);
    }
    if (payment) {
      let amount = BigInt(payment.amount);
      const make = () =>
        output({
          address: core.serializeAddress({ pubKeyHash: payment!.owner }, 0),
          value: { lovelace: amount },
          datum: { type: "inline", data: paymentData(request.claim!) },
          label: "kroniq-payment",
        });
      for (
        let attempt = 0;
        attempt < 5 && amount < minCoin(make(), params);
        attempt++
      )
        amount = minCoin(make(), params);
      parts.push(make());
    }
    parts.push(
      spend.plutus({
        utxo: {
          input: {
            txHash: registry.utxo.tx_hash,
            outputIndex: registry.utxo.output_index,
          },
          output: {
            address: registry.utxo.address,
            amount: registry.utxo.amount,
            plutusData: registry.utxo.inline_datum!,
          },
        },
        script: identity.registryScript,
        datum: "inline",
        redeemer: { data: mConStr0([]) },
      }),
      spend.plutus({
        utxo: {
          input: { txHash: utxo.tx_hash, outputIndex: utxo.output_index },
          output: {
            address: utxo.address,
            amount: utxo.amount,
            plutusData: utxo.inline_datum!,
          },
        },
        script: identity.claimScript,
        datum: "inline",
        redeemer: { data: 0 },
      }),
      guard.pubKey({ keyHash: signer }),
      validity({ ...(from !== undefined ? { from } : {}), until }),
    );
    const builder = new TxBuilder({
      network: "preprod",
      provider,
      evaluator: provider,
      params,
    });
    const built = await builder.build(parts, {
      payer: { changeAddress: request.changeAddress, utxos: payerInputs },
    });
    if (
      built.outputs[0]?.label !== "kroniq-registry" ||
      outgoing.some(
        (_, i) => built.outputs[i + 1]?.label !== `kroniq-staked-claim-${i}`,
      )
    )
      throw new ApiError(
        422,
        "OUTPUT_ORDER",
        "The wallet builder changed the claim output order.",
      );
    return {
      unsignedTx: built.tx,
      txHash: built.txHash,
      fee: built.fee.toString(),
      expiresAt: until,
      requiredSigner: signer,
      action: request.action,
      outputs: built.outputs.map((item) => ({
        address: item.address,
        lovelace: (item.value.lovelace ?? 0n).toString(),
        label: item.label ?? null,
      })),
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      422,
      "BUILD_FAILED",
      "Staked claim transaction failed to build. Refresh inputs and try again.",
    );
  }
}

export async function buildRewardTransaction(
  request: BuildRequest,
  payerInputs: UTxO[],
) {
  requireValue(
    request.registry &&
      (request.action === "collect" || request.action === "claim-rewards"),
    "Choose a reward action and registry.",
  );
  const registry = await currentRegistry(request.registry);
  const state = registry.state;
  const identity = stakingIdentity(state.lock, state.stakeScript);
  const { owner: signer } = walletAddress(request.changeAddress);
  const now = Date.now();
  const until = now + 300000;
  const oldAda = BigInt(
    registry.utxo.amount.find((item) => item.unit === "lovelace")?.quantity ??
      "0",
  );
  let nextState: RegistryState;
  let nextAda: bigint;
  let reward = 0n;
  let beneficiary = "";
  let stakeScript: ReturnType<typeof stakingScriptFor> | undefined;
  if (request.action === "collect") {
    const balance = await rewardBalance(request.registry);
    reward = balance.withdrawable;
    requireValue(
      reward > 0n,
      "No staking rewards are available to collect yet.",
    );
    const delegations = await chain<{ pool_id: string }[]>(
      `/accounts/${balance.rewardAddress}/delegations?count=1&order=desc`,
    );
    requireValue(
      delegations.length === 1,
      "The staking account is not delegated.",
    );
    const poolHash = deserializePoolId(delegations[0].pool_id);
    stakeScript = stakingScriptFor(state.lock, poolHash);
    if (resolveScriptHash(stakeScript.code, "V3") !== state.stakeScript)
      throw new ApiError(
        409,
        "POOL_CHANGED",
        "The staking pool no longer matches this lock.",
      );
    nextState = {
      ...state,
      totalRewards: (BigInt(state.totalRewards) + reward).toString(),
    };
    nextAda = oldAda + reward;
  } else {
    const index = request.positionIndex!;
    const position = state.positions[index];
    requireValue(
      position && position.redeemed && state.maturity <= now,
      "Redeem principal and wait until maturity before claiming rewards.",
    );
    const earned = rewardEntitlement(
      state.positions.map((item) => item.principal),
      index,
      state.totalRewards,
    );
    reward = earned - BigInt(position.paidRewards);
    requireValue(
      reward > 0n,
      "No reward payout is available for this position yet.",
    );
    beneficiary = position.owner;
    nextState = {
      ...state,
      positions: state.positions.map((item, i) =>
        i === index ? { ...item, paidRewards: earned.toString() } : item,
      ),
    };
    nextAda = oldAda - reward;
  }
  const provider = meshProvider();
  try {
    const params = await provider.fetchProtocolParameters();
    const makeRegistry = () =>
      output({
        address: identity.registryAddress,
        value: { lovelace: nextAda, [identity.beaconUnit]: 1n },
        datum: { type: "inline", data: registryData(nextState) },
        label: "kroniq-registry",
      });
    if (request.action === "claim-rewards") {
      for (
        let attempt = 0;
        attempt < 5 && nextAda < minCoin(makeRegistry(), params);
        attempt++
      )
        nextAda = minCoin(makeRegistry(), params);
    }
    const parts: TxPart[] = [makeRegistry()];
    if (request.action === "claim-rewards") {
      let payout = reward;
      const make = () =>
        output({
          address: core.serializeAddress({ pubKeyHash: beneficiary }, 0),
          value: { lovelace: payout },
          datum: {
            type: "inline",
            data: mConStr0([
              refData(request.registry!),
              BigInt(request.positionIndex!),
            ]),
          },
          label: "kroniq-reward-payment",
        });
      for (
        let attempt = 0;
        attempt < 5 && payout < minCoin(make(), params);
        attempt++
      )
        payout = minCoin(make(), params);
      parts.push(make());
    }
    parts.push(
      spend.plutus({
        utxo: meshUtxo(registry.utxo),
        script: identity.registryScript,
        datum: "inline",
        redeemer: {
          data:
            request.action === "collect"
              ? mConStr1([])
              : mConStr2([BigInt(request.positionIndex!)]),
        },
      }),
    );
    if (stakeScript)
      parts.push(
        withdrawal.plutus({
          script: stakeScript,
          amount: reward,
          redeemer: { data: 0 },
        }),
      );
    parts.push(
      validity({
        ...(request.action === "claim-rewards" ? { from: state.maturity } : {}),
        until,
      }),
    );
    const builder = new TxBuilder({
      network: "preprod",
      provider,
      evaluator: provider,
      params,
    });
    const built = await builder.build(parts, {
      payer: { changeAddress: request.changeAddress, utxos: payerInputs },
    });
    if (built.outputs[0]?.label !== "kroniq-registry")
      throw new ApiError(
        422,
        "OUTPUT_ORDER",
        "The builder changed the registry output order.",
      );
    return {
      unsignedTx: built.tx,
      txHash: built.txHash,
      fee: built.fee.toString(),
      expiresAt: until,
      requiredSigner: signer,
      action: request.action,
      outputs: built.outputs.map((item) => ({
        address: item.address,
        lovelace: (item.value.lovelace ?? 0n).toString(),
        label: item.label ?? null,
      })),
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      422,
      "BUILD_FAILED",
      "Reward transaction failed to build. Refresh and try again.",
    );
  }
}
