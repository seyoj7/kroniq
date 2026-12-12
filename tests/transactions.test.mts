import { test } from "node:test";
import assert from "node:assert/strict";
import { core, serializeData, DEFAULT_PROTOCOL_PARAMETERS } from "@meshsdk/core";
import { contractConfig } from "../backend/config.ts";
import { claimData, decodeClaim } from "../backend/data.ts";
import { planTransaction, planOutputs, selectWalletInputs } from "../backend/transactions.ts";
import { claim, now, owner, buyer, address, ref, request } from "./fixtures.mts";

test("partial listing conserves principal, maturity and input provenance", () => {
  const plan = planTransaction(
    request("list", { amount: "40000000", price: "36000000" }),
    claim,
    now,
  );
  const outputs = plan.outputs.map((o) => decodeClaim(serializeData(o.datum)));
  assert.deepEqual(
    outputs.map((o) => o.principal),
    ["40000000", "60000000"],
  );
  for (const output of outputs) {
    assert.equal(output.maturity, claim.maturity);
    assert.deepEqual(output.origin, ref);
  }
  assert.equal(outputs[0].listingPrice, "36000000");
});

test("buy transfers ownership and includes seller payment before maturity", () => {
  const plan = planTransaction(
    request("buy", {
      changeAddress: core.serializeAddress({ pubKeyHash: buyer }, 0),
    }),
    { ...claim, listingPrice: "90000000" },
    claim.maturity - 1,
  );
  assert.equal(plan.until, claim.maturity);
  assert.equal(decodeClaim(serializeData(plan.outputs[0].datum)).owner, buyer);
  assert.equal(plan.outputs[1].principal, "90000000");
  assert.equal(plan.outputs[1].address, address);
  assert.throws(() =>
    planTransaction(
      request("buy"),
      { ...claim, listingPrice: "90000000" },
      claim.maturity,
    ),
  );
});

test("owner authorization and maturity apply to redemption and cancellation", () => {
  assert.throws(() => planTransaction(request("redeem"), claim, now));
  assert.equal(
    planTransaction(request("redeem"), claim, claim.maturity).from,
    claim.maturity,
  );
  assert.throws(() =>
    planTransaction(
      request("cancel", {
        changeAddress: core.serializeAddress({ pubKeyHash: buyer }, 0),
      }),
      { ...claim, listingPrice: "1" },
      now,
    ),
  );
  const plan = planTransaction(
    request("cancel"),
    { ...claim, listingPrice: "1" },
    claim.maturity,
  );
  assert.equal(
    decodeClaim(serializeData(plan.outputs[0].datum)).listingPrice,
    null,
  );
});

test("network minimum rejects small locks and dust remainders", () => {
  const params = DEFAULT_PROTOCOL_PARAMETERS;
  assert.throws(
    () =>
      planOutputs(
        planTransaction(
          request("lock", { principal: "1", maturity: claim.maturity }),
          undefined,
          now,
        ),
        params,
      ),
    /needs at least/,
  );
  assert.throws(
    () =>
      planOutputs(
        planTransaction(
          request("list", { amount: "99999999", price: "90000000" }),
          claim,
          now,
        ),
        params,
      ),
    /needs at least/,
  );
  assert.equal(
    planOutputs(
      planTransaction(
        request("list", { amount: "40000000", price: "36000000" }),
        claim,
        now,
      ),
      params,
    ).length,
    2,
  );
});

test("spent and foreign wallet inputs cannot be supplied by clients", () => {
  assert.throws(() => selectWalletInputs(request("buy"), []), /wallet input/);
  assert.throws(
    () =>
      selectWalletInputs(request("buy"), [
        {
          tx_hash: ref.txHash,
          output_index: 0,
          address: contractConfig().address,
          amount: [],
          inline_datum: null,
          data_hash: null,
          reference_script_hash: null,
        },
      ]),
    /wallet input/,
  );
  const live = {
    tx_hash: "dd".repeat(32),
    output_index: 1,
    address,
    amount: [{ unit: "lovelace", quantity: "20000000" }],
    inline_datum: null,
    data_hash: null,
    reference_script_hash: null,
  };
  const selected = selectWalletInputs(
    request("redeem", {
      walletInputs: [
        ref,
        { txHash: live.tx_hash, outputIndex: live.output_index },
      ],
    }),
    [live],
  );
  assert.deepEqual(
    selected.map((input) => input.input),
    [{ txHash: live.tx_hash, outputIndex: live.output_index }],
  );
  assert.throws(
    () =>
      selectWalletInputs(
        request("redeem", {
          walletInputs: [
            { txHash: live.tx_hash, outputIndex: live.output_index },
          ],
        }),
        [{ ...live, inline_datum: "00" }],
      ),
    /wallet input/,
  );
});
