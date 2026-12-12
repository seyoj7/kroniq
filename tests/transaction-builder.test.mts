import { test } from "node:test";
import assert from "node:assert/strict";
import { core, serializeData, DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, TxBuilder, guard, validity, spend, resolveTxHash, type TxPart } from "@meshsdk/core";
import { contractConfig } from "../backend/config.ts";
import { claimData, actionData } from "../backend/data.ts";
import { planTransaction, planOutputs } from "../backend/transactions.ts";
import { claim, owner, address, ref, request } from "./fixtures.mts";

test("Mesh builds and locally evaluates every contract spending action", async () => {
  const time = Date.now();
  for (const action of ["lock", "list", "buy", "cancel", "redeem"] as const) {
    const current = {
      ...claim,
      maturity: action === "redeem" ? time - 60000 : time + 600000,
      listingPrice: action === "buy" || action === "cancel" ? "90000000" : null,
    };
    const req = request(action, {
      principal: "100000000",
      maturity: time + 600000,
      amount: "40000000",
      price: "36000000",
    });
    const plan = planTransaction(
      req,
      action === "lock" ? undefined : current,
      time,
    );
    const parts: TxPart[] = [
      ...planOutputs(plan, DEFAULT_PROTOCOL_PARAMETERS),
      guard.pubKey({ keyHash: owner }),
      validity({ from: plan.from, until: plan.until }),
    ];
    if (action !== "lock")
      parts.push(
        spend.plutus({
          utxo: {
            input: ref,
            output: {
              address: contractConfig().address,
              amount: [{ unit: "lovelace", quantity: current.principal }],
              plutusData: serializeData(claimData(current)),
            },
          },
          script: contractConfig().script,
          datum: "inline",
          redeemer: { data: actionData(action, owner, req.amount, req.price) },
        }),
      );
    const builder = new TxBuilder({
      network: "preprod",
      params: DEFAULT_PROTOCOL_PARAMETERS,
      costModels: [
        DEFAULT_V1_COST_MODEL_LIST,
        DEFAULT_V2_COST_MODEL_LIST,
        DEFAULT_V3_COST_MODEL_LIST,
      ],
    });
    const result = await builder.build(parts, {
      payer: {
        changeAddress: address,
        utxos: [0, 1].map((i) => ({
          input: { txHash: "dd".repeat(32), outputIndex: i },
          output: {
            address,
            amount: [{ unit: "lovelace", quantity: "500000000" }],
          },
        })),
      },
    });
    assert.equal(resolveTxHash(result.tx), result.txHash, action);
    assert.ok(result.fee > 0n, action);
  }
});
