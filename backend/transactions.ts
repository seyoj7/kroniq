import "server-only";
import {
  core,
  guard,
  minCoin,
  output,
  spend,
  TxBuilder,
  validity,
} from "@meshsdk/core";
import type { Data, OutputPart, Protocol, TxPart } from "@meshsdk/core";
import type { BuildRequest, Claim, ClaimReference } from "../types/api.ts";
import { contractConfig } from "./config.ts";
import { currentClaim } from "./claims.ts";
import { actionData, claimData, paymentData, walletAddress } from "./data.ts";
import { ApiError, requireValue } from "./errors.ts";
import {
  buildRewardTransaction,
  buildStakedLock,
  buildStakedTransition,
} from "./staking-transactions.ts";
import {
  addressOutputs,
  meshProvider,
  meshUtxo,
  type ChainOutput,
} from "./provider.ts";

type PlannedOutput = {
  address: string;
  principal: string;
  datum: Data;
  claim: boolean;
};
export type Plan = {
  outputs: PlannedOutput[];
  signer: string;
  from?: number;
  until: number;
};

/** Contract-specific transitions, independent of provider and coin selection. */
export function planTransaction(
  request: BuildRequest,
  current?: Claim,
  now = Date.now(),
): Plan {
  const { address } = contractConfig();
  const { owner } = walletAddress(request.changeAddress);
  const result: Plan = { outputs: [], signer: owner, until: now + 300000 };
  const addClaim = (claim: Omit<Claim, keyof ClaimReference | "status">) => {
    result.outputs.push({
      address,
      principal: claim.principal,
      datum: claimData(claim),
      claim: true,
    });
  };
  if (request.action === "lock") {
    requireValue(
      request.maturity! > now + 60000,
      "Choose a maturity at least one minute in the future.",
    );
    result.until = Math.min(result.until, request.maturity!);
    addClaim({
      owner,
      maturity: request.maturity!,
      principal: request.principal!,
      listingPrice: null,
      origin: null,
    });
    return result;
  }
  requireValue(
    current &&
      request.claim &&
      current.txHash === request.claim.txHash &&
      current.outputIndex === request.claim.outputIndex,
    "Claim reference mismatch.",
  );
  const next = { ...current, origin: request.claim };
  if (request.action !== "buy" && owner !== current.owner) {
    throw new ApiError(403, "NOT_OWNER", "This wallet does not own the claim.");
  }
  if (request.action === "list" || request.action === "buy") {
    requireValue(
      current.maturity > now,
      "Purchases and listings must occur before maturity.",
    );
    result.until = Math.min(result.until, current.maturity);
  }
  if (request.action === "list") {
    requireValue(
      current.listingPrice === null,
      "Cancel the existing listing before changing its terms.",
    );
    const amount = BigInt(request.amount!);
    requireValue(
      amount > 0n && amount <= BigInt(current.principal),
      "The listing amount exceeds the claim.",
    );
    requireValue(
      BigInt(request.price!) > 0n && BigInt(request.price!) < amount,
      "The price must be positive and below the listed principal.",
    );
    addClaim({
      ...next,
      principal: amount.toString(),
      listingPrice: request.price!,
    });
    const remaining = BigInt(current.principal) - amount;
    if (remaining > 0n)
      addClaim({
        ...next,
        principal: remaining.toString(),
        listingPrice: null,
      });
  } else if (request.action === "buy") {
    requireValue(
      current.listingPrice !== null,
      "The claim is not listed for sale.",
    );
    addClaim({ ...next, owner, listingPrice: null });
    result.outputs.push({
      address: core.serializeAddress({ pubKeyHash: current.owner }, 0),
      principal: current.listingPrice,
      datum: paymentData(request.claim),
      claim: false,
    });
  } else if (request.action === "cancel") {
    requireValue(current.listingPrice !== null, "The claim is not listed.");
    addClaim({ ...next, listingPrice: null });
  } else {
    requireValue(current.maturity <= now, "The claim has not matured yet.");
    result.from = current.maturity;
    result.outputs.push({
      address: request.changeAddress,
      principal: current.principal,
      datum: paymentData(request.claim),
      claim: false,
    });
  }
  return result;
}

export function planOutputs(
  plan: Plan,
  params: Pick<Protocol, "coinsPerUtxoSize">,
): OutputPart[] {
  return plan.outputs.map((planned, index) => {
    let amount = BigInt(planned.principal);
    const make = () =>
      output({
        address: planned.address,
        value: { lovelace: amount },
        datum: { type: "inline", data: planned.datum },
        label: `kroniq-${index}`,
      });
    let part = make();
    const minimum = minCoin(part, params);
    if (planned.claim && amount < minimum) {
      throw new ApiError(
        422,
        "CLAIM_TOO_SMALL",
        `Claim output ${index + 1} needs at least ${minimum} lovelace. Increase the claim or avoid this split.`,
      );
    }
    // Payouts can exceed the asking price/principal; the payer funds any minimum-ADA top-up.
    for (
      let attempt = 0;
      amount < minCoin(part, params) && attempt < 5;
      attempt++
    ) {
      amount = minCoin(part, params);
      part = make();
    }
    return part;
  });
}

export function selectWalletInputs(
  request: BuildRequest,
  available: ChainOutput[],
) {
  const usable = request.walletInputs.flatMap((ref) => {
    const found = available.find(
      (u) => u.tx_hash === ref.txHash && u.output_index === ref.outputIndex,
    );
    if (
      !found ||
      found.address !== request.changeAddress ||
      found.reference_script_hash ||
      found.inline_datum ||
      found.data_hash
    )
      return [];
    return [meshUtxo(found)];
  });
  if (!usable.length) {
    throw new ApiError(
      409,
      "INPUT_UNAVAILABLE",
      "No current spendable wallet inputs were found at the claim owner's address. Refresh your wallet or fund that address for fees and collateral.",
    );
  }
  return usable;
}

export async function buildTransaction(request: BuildRequest) {
  const available = await addressOutputs(request.changeAddress);
  const payerInputs = selectWalletInputs(request, available);
  if (request.action === "stake") return buildStakedLock(request, payerInputs);
  if (request.action === "collect" || request.action === "claim-rewards")
    return buildRewardTransaction(request, payerInputs);
  let current: Awaited<ReturnType<typeof currentClaim>> | undefined;
  if (request.claim) {
    try {
      current = await currentClaim(request.claim);
    } catch (error) {
      if (error instanceof ApiError && error.code === "CLAIM_UNAVAILABLE")
        return buildStakedTransition(request, payerInputs);
      throw error;
    }
  }
  const provider = meshProvider();
  try {
    const params = await provider.fetchProtocolParameters();
    const plan = planTransaction(request, current?.claim);
    const parts: TxPart[] = [
      ...planOutputs(plan, params),
      guard.pubKey({ keyHash: plan.signer }),
      validity({ from: plan.from, until: plan.until }),
    ];
    if (current) {
      parts.push(
        spend.plutus({
          utxo: meshUtxo(current.utxo),
          script: contractConfig().script,
          datum: "inline",
          redeemer: {
            data: actionData(
              request.action,
              plan.signer,
              request.amount,
              request.price,
            ),
          },
        }),
      );
    }
    const builder = new TxBuilder({
      network: "preprod",
      provider,
      evaluator: provider,
      params,
    });
    const built = await builder.build(parts, {
      payer: { changeAddress: request.changeAddress, utxos: payerInputs },
    });
    return {
      unsignedTx: built.tx,
      txHash: built.txHash,
      fee: built.fee.toString(),
      expiresAt: plan.until,
      requiredSigner: plan.signer,
      action: request.action,
      outputs: built.outputs.map((o) => ({
        address: o.address,
        lovelace: (o.value.lovelace ?? 0n).toString(),
        label: o.label ?? null,
      })),
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    // Only expose fixed messages. SDK errors can contain provider credentials.
    const code = (error as { code?: string })?.code;
    const messages: Record<string, string> = {
      INSUFFICIENT_FUNDS:
        "The selected wallet inputs cannot cover the payment and fees.",
      INSUFFICIENT_COLLATERAL:
        "Include a separate ADA wallet UTxO for script collateral.",
      OUTPUT_BELOW_MIN_COIN:
        "An output is below the network minimum ADA requirement.",
      VALID_FROM_FUTURE:
        "The node has not reached the claim's maturity yet. Try again after the next block.",
    };
    throw new ApiError(
      422,
      "BUILD_FAILED",
      messages[code ?? ""] ??
        "Transaction construction or script evaluation failed. Refresh the claim and wallet inputs, then try again.",
    );
  }
}
