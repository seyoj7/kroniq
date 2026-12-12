import "server-only";
import type { Claim, ClaimReference } from "../types/api.ts";
import { contractConfig } from "./config.ts";
import { decodeClaim } from "./data.ts";
import { addressPage, addressOutputs, type ChainOutput } from "./provider.ts";
import { ApiError } from "./errors.ts";
import { stakedClaimsPage } from "./staked-claims.ts";

export function verifiedClaim(
  utxo: ChainOutput,
  address: string,
  now = Date.now(),
): Claim | null {
  if (
    utxo.address !== address ||
    !utxo.inline_datum ||
    utxo.reference_script_hash ||
    utxo.amount.length !== 1
  )
    return null;
  try {
    const data = decodeClaim(utxo.inline_datum);
    if (
      utxo.amount[0].unit !== "lovelace" ||
      utxo.amount[0].quantity !== data.principal
    )
      return null;
    return {
      txHash: utxo.tx_hash,
      outputIndex: utxo.output_index,
      ...data,
      status:
        data.maturity <= now
          ? "matured"
          : data.listingPrice
            ? "listed"
            : "unlisted",
    };
  } catch {
    return null;
  }
}

export async function claimsPage(page: number, owner?: string, market = false) {
  const { address } = contractConfig();
  const [utxos, staked] = await Promise.all([
    addressPage(address, page),
    stakedClaimsPage(page),
  ]);
  const now = Date.now();
  const claims = [...utxos
    .map((u) => verifiedClaim(u, address, now))
    .filter((c): c is Claim => c !== null), ...staked.claims]
    .filter(
      (c): c is Claim =>
        (!owner || c.owner === owner) &&
        (!market || c.status === "listed"),
    );
  // Pages count raw chain UTxOs; a filtered page may be empty with more pages remaining.
  return {
    claims,
    page,
    nextPage: utxos.length === 100 || staked.rawCount === 100 ? page + 1 : null,
    asOf: now,
  };
}

export async function currentClaim(ref: ClaimReference) {
  const { address } = contractConfig();
  const utxos = await addressOutputs(address);
  const utxo = utxos.find(
    (u) => u.output_index === ref.outputIndex && u.tx_hash === ref.txHash,
  );
  const claim = utxo && verifiedClaim(utxo, address);
  if (!utxo || !claim)
    throw new ApiError(
      409,
      "CLAIM_UNAVAILABLE",
      "The claim is spent, malformed, or no longer available.",
    );
  return { utxo, claim };
}
