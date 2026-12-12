import "server-only";
import {
  applyParamsToScript,
  core,
  deserializePoolId,
  deserializeDatum,
  mConStr0,
  mConStr1,
  resolveScriptHash,
  serializePlutusScript,
  serializeRewardAddress,
} from "@meshsdk/core";
import type { Data } from "@meshsdk/core";
import blueprint from "../contract/plutus.json" with { type: "json" };
import type { ClaimReference } from "../types/api.ts";
import {
  constructor,
  datumInt,
  keyHash,
  lovelace,
  refData,
  reference,
} from "./data.ts";
import { ApiError } from "./errors.ts";

export const BEACON_NAME = "4b524f4e49515f4c4f434b";

function compiled(title: string) {
  const validator = blueprint.validators.find((entry) => entry.title === title);
  if (!validator)
    throw new ApiError(503, "INVALID_CONTRACT", `Missing ${title} validator.`);
  return validator.compiledCode;
}

function asScript(code: string) {
  return { code, version: "V3" as const };
}

export function stakingPool() {
  // The operator may override this Preprod pool without changing the contract.
  const configured =
    process.env.STAKING_POOL_ID?.trim() ||
    "pool1g92qpc3t67lyecv0hrkllwua2q59sgyjs82v69s3ccenjc99cnc";
  try {
    const hash = /^[a-f0-9]{56}$/i.test(configured)
      ? configured.toLowerCase()
      : deserializePoolId(configured);
    if (!/^[a-f0-9]{56}$/.test(hash)) throw new Error("Invalid pool hash");
    return { id: configured, hash };
  } catch {
    throw new ApiError(
      503,
      "INVALID_POOL",
      "Set a valid Preprod stake pool ID.",
    );
  }
}

/** Script hashes form a one-way dependency chain: claim -> registry -> stake -> beacon. */
export function stakingBase() {
  const claimScript = asScript(
    core.normalizePlutusScript(
      compiled("staked_claims.staked_claims.spend"),
      "DoubleCBOR",
    ),
  );
  const claimHash = resolveScriptHash(claimScript.code, "V3");
  const registryScript = asScript(
    applyParamsToScript(compiled("reward_registry.reward_registry.spend"), [
      claimHash,
    ]),
  );
  const registryHash = resolveScriptHash(registryScript.code, "V3");
  const registryAddress = serializePlutusScript(
    registryScript,
    undefined,
    0,
  ).address;
  return {
    claimScript,
    claimHash,
    registryScript,
    registryHash,
    registryAddress,
  };
}

export function stakingIdentity(lock: ClaimReference, stakeHash: string) {
  const base = stakingBase();
  const beaconScript = asScript(
    applyParamsToScript(compiled("reward_beacon.reward_beacon.mint"), [
      refData(lock),
      base.registryHash,
      base.claimHash,
      stakeHash,
    ]),
  );
  const beaconPolicy = resolveScriptHash(beaconScript.code, "V3");
  const claimAddress = serializePlutusScript(
    base.claimScript,
    stakeHash,
    0,
    true,
  ).address;
  return {
    ...base,
    lock,
    stakeHash,
    claimAddress,
    beaconScript,
    beaconPolicy,
    beaconUnit: beaconPolicy + BEACON_NAME,
  };
}

export function stakingScripts(lock: ClaimReference) {
  const base = stakingBase();
  const pool = stakingPool();
  const stakeScript = stakingScriptFor(lock, pool.hash);
  const stakeHash = resolveScriptHash(stakeScript.code, "V3");
  const identity = stakingIdentity(lock, stakeHash);
  const rewardAddress = serializeRewardAddress(stakeHash, true, 0) as string;
  return {
    ...identity,
    pool,
    stakeScript,
    rewardAddress,
  };
}

export function stakingScriptFor(lock: ClaimReference, poolHash: string) {
  const base = stakingBase();
  return asScript(
    applyParamsToScript(compiled("stake_rewards.stake_rewards.publish"), [
      refData(lock),
      poolHash,
      base.registryHash,
    ]),
  );
}

const none = () => mConStr1([]);
const falseData = () => mConStr0([]);
const some = (value: Data) => mConStr0([value]);

export type StakedPosition = {
  transactionId: string | null;
  outputIndex: number;
  owner: string;
  principal: string;
  listingPrice: string | null;
  origin: ClaimReference | null;
  redeemed: boolean;
  paidRewards: string;
};
export type RegistryState = {
  lock: ClaimReference;
  beaconPolicy: string;
  originalPrincipal: string;
  maturity: number;
  stakeScript: string;
  positions: StakedPosition[];
  totalRewards: string;
};

export function positionData(position: StakedPosition): Data {
  return mConStr0([
    position.transactionId ? some(position.transactionId) : none(),
    BigInt(position.outputIndex),
    position.owner,
    BigInt(position.principal),
    position.listingPrice ? some(BigInt(position.listingPrice)) : none(),
    position.origin ? some(refData(position.origin)) : none(),
    position.redeemed ? mConStr1([]) : falseData(),
    BigInt(position.paidRewards),
  ]);
}

export function registryData(state: RegistryState): Data {
  return mConStr0([
    refData(state.lock),
    state.beaconPolicy,
    BigInt(state.originalPrincipal),
    BigInt(state.maturity),
    state.stakeScript,
    state.positions.map(positionData),
    BigInt(state.totalRewards),
  ]);
}

export function stakedClaimData(
  state: RegistryState,
  position: StakedPosition,
): Data {
  return mConStr0([
    refData(state.lock),
    state.beaconPolicy,
    BigInt(state.originalPrincipal),
    position.owner,
    BigInt(state.maturity),
    BigInt(position.principal),
    position.listingPrice ? some(BigInt(position.listingPrice)) : none(),
    position.origin ? some(refData(position.origin)) : none(),
  ]);
}

export function initialRegistry(
  lock: ClaimReference,
  owner: string,
  principal: string,
  maturity: number,
  policy: string,
  stakeScript: string,
): RegistryState {
  return {
    lock,
    beaconPolicy: policy,
    originalPrincipal: principal,
    maturity,
    stakeScript,
    positions: [
      {
        transactionId: null,
        outputIndex: 1,
        owner,
        principal,
        listingPrice: null,
        origin: null,
        redeemed: false,
        paidRewards: "0",
      },
    ],
    totalRewards: "0",
  };
}

function bytes(value: unknown): string {
  if (
    !value ||
    typeof value !== "object" ||
    typeof (value as { bytes?: unknown }).bytes !== "string"
  )
    throw new ApiError(422, "INVALID_DATUM", "Invalid on-chain bytes.");
  return (value as { bytes: string }).bytes.toLowerCase();
}

function option(value: unknown): unknown | null {
  if (
    (value as { constructor?: number | bigint })?.constructor === 0 ||
    (value as { constructor?: number | bigint })?.constructor === 0n
  )
    return constructor(value, 0, 1)[0];
  constructor(value, 1, 0);
  return null;
}

function ref(value: unknown): ClaimReference {
  const [hash, index] = constructor(value, 0, 2);
  return reference({
    txHash: bytes(hash),
    outputIndex: Number(datumInt(index)),
  });
}

function boolean(value: unknown): boolean {
  if (
    (value as { constructor?: number | bigint })?.constructor === 0 ||
    (value as { constructor?: number | bigint })?.constructor === 0n
  ) {
    constructor(value, 0, 0);
    return false;
  }
  constructor(value, 1, 0);
  return true;
}

export function decodeStakedClaim(cbor: string) {
  const [
    lock,
    beaconPolicy,
    originalPrincipal,
    owner,
    maturity,
    principal,
    listingPrice,
    origin,
  ] = constructor(deserializeDatum<unknown>(cbor), 0, 8);
  const policy = bytes(beaconPolicy);
  if (!/^[a-f0-9]{56}$/.test(policy))
    throw new ApiError(422, "INVALID_DATUM", "Invalid beacon policy.");
  const time = datumInt(maturity);
  if (time <= 0n || time > BigInt(Number.MAX_SAFE_INTEGER))
    throw new ApiError(422, "INVALID_DATUM", "Invalid maturity.");
  return {
    lock: ref(lock),
    beaconPolicy: policy,
    originalPrincipal: lovelace(datumInt(originalPrincipal).toString()),
    owner: keyHash(bytes(owner)),
    maturity: Number(time),
    principal: lovelace(datumInt(principal).toString()),
    listingPrice:
      option(listingPrice) === null
        ? null
        : lovelace(datumInt(option(listingPrice)).toString()),
    origin: option(origin) === null ? null : ref(option(origin)),
  };
}

export function decodeRegistry(cbor: string): RegistryState {
  const [
    lock,
    beaconPolicy,
    originalPrincipal,
    maturity,
    stakeScript,
    positions,
    totalRewards,
  ] = constructor(deserializeDatum<unknown>(cbor), 0, 7);
  const entries = (positions as { list?: unknown })?.list;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 100)
    throw new ApiError(422, "INVALID_DATUM", "Invalid reward positions.");
  const time = datumInt(maturity);
  if (time <= 0n || time > BigInt(Number.MAX_SAFE_INTEGER))
    throw new ApiError(422, "INVALID_DATUM", "Invalid maturity.");
  const policy = bytes(beaconPolicy);
  const stake = bytes(stakeScript);
  if (!/^[a-f0-9]{56}$/.test(policy) || !/^[a-f0-9]{56}$/.test(stake))
    throw new ApiError(422, "INVALID_DATUM", "Invalid registry script hash.");
  return {
    lock: ref(lock),
    beaconPolicy: policy,
    originalPrincipal: lovelace(datumInt(originalPrincipal).toString()),
    maturity: Number(time),
    stakeScript: stake,
    positions: entries.map((value): StakedPosition => {
      const [
        transactionId,
        index,
        owner,
        principal,
        listingPrice,
        origin,
        redeemed,
        paidRewards,
      ] = constructor(value, 0, 8);
      const tx = option(transactionId);
      const listing = option(listingPrice);
      const source = option(origin);
      const hash = tx === null ? null : bytes(tx);
      const outputIndex = Number(datumInt(index));
      if (
        (hash !== null && !/^[a-f0-9]{64}$/.test(hash)) ||
        !Number.isSafeInteger(outputIndex) ||
        outputIndex < 0
      )
        throw new ApiError(
          422,
          "INVALID_DATUM",
          "Invalid reward position reference.",
        );
      return {
        transactionId: hash,
        outputIndex,
        owner: keyHash(bytes(owner)),
        principal: lovelace(datumInt(principal).toString()),
        listingPrice:
          listing === null ? null : lovelace(datumInt(listing).toString()),
        origin: source === null ? null : ref(source),
        redeemed: boolean(redeemed),
        paidRewards: datumInt(paidRewards).toString(),
      };
    }),
    totalRewards: datumInt(totalRewards).toString(),
  };
}
