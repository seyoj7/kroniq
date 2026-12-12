import "server-only";
import {
  core,
  deserializeAddress,
  deserializeDatum,
  mConStr0,
  mConStr1,
  mConStr2,
  mConStr3,
} from "@meshsdk/core";
import type { Data } from "@meshsdk/core";
import type { Claim, ClaimReference, BuildRequest } from "../types/api.ts";
import { ApiError, requireValue } from "./errors.ts";

export function keyHash(value: unknown): string {
  requireValue(
    typeof value === "string" && /^[a-f0-9]{56}$/i.test(value),
    "Expected a 28-byte payment key hash.",
  );
  return value.toLowerCase();
}
export function reference(value: unknown): ClaimReference {
  requireValue(
    value !== null && typeof value === "object",
    "Expected a claim reference.",
  );
  const ref = value as Record<string, unknown>;
  requireValue(
    typeof ref.txHash === "string" && /^[a-f0-9]{64}$/i.test(ref.txHash),
    "Invalid transaction hash.",
  );
  requireValue(
    Number.isSafeInteger(ref.outputIndex) &&
      Number(ref.outputIndex) >= 0 &&
      Number(ref.outputIndex) <= 65535,
    "Invalid output index.",
  );
  return {
    txHash: ref.txHash.toLowerCase(),
    outputIndex: Number(ref.outputIndex),
  };
}
export function lovelace(value: unknown): string {
  requireValue(
    typeof value === "string" && /^[1-9][0-9]{0,16}$/.test(value),
    "Amounts must be positive integer lovelace strings.",
  );
  requireValue(
    BigInt(value) <= 45000000000000000n,
    "Amount exceeds the ADA supply.",
  );
  return value;
}
export function walletAddress(value: unknown): {
  address: string;
  owner: string;
} {
  requireValue(
    typeof value === "string" &&
      value.length <= 200 &&
      value.startsWith("addr_test1"),
    "Use a testnet payment address in bech32 format.",
  );
  try {
    requireValue(
      core.deserializeAddress(value).getNetworkId() === 0,
      "Use a testnet address.",
    );
    return {
      address: value,
      owner: keyHash(deserializeAddress(value).pubKeyHash),
    };
  } catch {
    throw new ApiError(400, "INVALID_REQUEST", "Use a valid testnet key payment address.");
  }
}

type Constr = { constructor: number | bigint; fields: unknown[] };
export function constructor(value: unknown, index: number, length: number): unknown[] {
  requireValue(
    value !== null && typeof value === "object",
    "Invalid datum constructor.",
  );
  const data = value as Constr;
  requireValue(
    (data.constructor === index || data.constructor === BigInt(index)) &&
      Array.isArray(data.fields) &&
      data.fields.length === length,
    "Invalid datum fields.",
  );
  return data.fields;
}
export function datumInt(value: unknown): bigint {
  requireValue(value !== null && typeof value === "object", "Invalid datum integer.");
  value = (value as { int?: unknown }).int;
  requireValue(
    typeof value === "bigint" ||
      (typeof value === "number" && Number.isSafeInteger(value)),
    "Invalid datum integer.",
  );
  return BigInt(value as bigint | number);
}

export function decodeClaim(
  cbor: string,
): Omit<Claim, keyof ClaimReference | "status"> {
  const [owner, maturity, principal, listing, origin] = constructor(
    deserializeDatum<unknown>(cbor),
    0,
    5,
  );
  const time = datumInt(maturity);
  requireValue(
    time > 0n && time <= BigInt(Number.MAX_SAFE_INTEGER),
    "Invalid maturity.",
  );
  const quantity = lovelace(datumInt(principal).toString());
  let listingPrice: string | null = null;
  if ((listing as Constr)?.constructor === 0n || (listing as Constr)?.constructor === 0) {
    listingPrice = lovelace(datumInt(constructor(listing, 0, 1)[0]).toString());
    requireValue(
      BigInt(listingPrice) < BigInt(quantity),
      "Price must be below principal.",
    );
  } else constructor(listing, 1, 0);
  let source: ClaimReference | null = null;
  if ((origin as Constr)?.constructor === 0n || (origin as Constr)?.constructor === 0) {
    const [hash, index] = constructor(constructor(origin, 0, 1)[0], 0, 2);
    source = reference({ txHash: (hash as { bytes?: unknown })?.bytes, outputIndex: Number(datumInt(index)) });
  } else constructor(origin, 1, 0);
  return {
    owner: keyHash((owner as { bytes?: unknown })?.bytes),
    maturity: Number(time),
    principal: quantity,
    listingPrice,
    origin: source,
  };
}

export const refData = (ref: ClaimReference) =>
  mConStr0([ref.txHash, ref.outputIndex]);
export const paymentData = (ref: ClaimReference) => mConStr0([refData(ref)]);
export function claimData(
  claim: Omit<Claim, keyof ClaimReference | "status">,
): Data {
  return mConStr0([
    claim.owner,
    BigInt(claim.maturity),
    BigInt(claim.principal),
    claim.listingPrice === null
      ? mConStr1([])
      : mConStr0([BigInt(claim.listingPrice)]),
    claim.origin === null ? mConStr1([]) : mConStr0([refData(claim.origin)]),
  ]);
}
export function actionData(
  action: BuildRequest["action"],
  owner: string,
  amount?: string,
  price?: string,
): Data {
  if (action === "list") return mConStr0([BigInt(amount!), BigInt(price!)]);
  if (action === "buy") return mConStr1([owner]);
  if (action === "cancel") return mConStr2([]);
  return mConStr3([]);
}

export function parseBuild(value: unknown): BuildRequest {
  requireValue(
    value !== null && typeof value === "object" && !Array.isArray(value),
    "Expected a JSON object.",
  );
  const body = value as Record<string, unknown>;
  requireValue(
    ["lock", "stake", "list", "buy", "cancel", "redeem", "collect", "claim-rewards"].includes(String(body.action)),
    "Unknown transaction action.",
  );
  let address: string;
  try {
    address = walletAddress(body.changeAddress).address;
  } catch {
    requireValue(false, "Use a valid testnet key payment address.");
  }
  requireValue(
    Array.isArray(body.walletInputs) &&
      body.walletInputs.length > 0 &&
      body.walletInputs.length <= 30,
    "Supply between 1 and 30 wallet input references.",
  );
  const inputs = body.walletInputs.map(reference);
  requireValue(
    new Set(inputs.map((r) => `${r.txHash}#${r.outputIndex}`)).size ===
      inputs.length,
    "Duplicate wallet input references.",
  );
  const action = body.action as BuildRequest["action"];
  const result: BuildRequest = {
    action,
    changeAddress: address,
    walletInputs: inputs,
  };
  if (action === "lock" || action === "stake") {
    result.principal = lovelace(body.principal);
    requireValue(
      Number.isSafeInteger(body.maturity) && Number(body.maturity) > 0,
      "Maturity must be a POSIX timestamp in milliseconds.",
    );
    result.maturity = Number(body.maturity);
  } else if (action === "collect" || action === "claim-rewards") {
    result.registry = reference(body.registry);
    if (action === "claim-rewards") {
      requireValue(Number.isSafeInteger(body.positionIndex) && Number(body.positionIndex) >= 0 && Number(body.positionIndex) < 100,
        "Choose a valid reward position.");
      result.positionIndex = Number(body.positionIndex);
    }
  } else result.claim = reference(body.claim);
  if (action === "list") {
    result.amount = lovelace(body.amount);
    result.price = lovelace(body.price);
  }
  return result;
}
