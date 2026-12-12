import { test } from "node:test";
import assert from "node:assert/strict";
import { core } from "@meshsdk/core";
import { walletFunding } from "../app/lib/lock.ts";
import { claim, owner, buyer, address, ref } from "./fixtures.mts";

test("listing funding selects the claim owner's inputs across wallet addresses", async () => {
  const otherAddress = core.serializeAddress({ pubKeyHash: buyer }, 0);
  const wallet = {
    getNetworkId: async () => 0,
    getChangeAddress: async () => otherAddress,
    getUtxos: async () => [
      {
        input: { ...ref, outputIndex: 0 },
        output: {
          address: otherAddress,
          amount: [{ unit: "lovelace", quantity: "500000000" }],
        },
      },
      {
        input: { ...ref, outputIndex: 1 },
        output: {
          address,
          amount: [{ unit: "lovelace", quantity: "20000000" }],
        },
      },
    ],
  };
  const funding = await walletFunding(wallet, owner);
  assert.equal(funding.changeAddress, address);
  assert.deepEqual(funding.walletInputs, [{ ...ref, outputIndex: 1 }]);
  await assert.rejects(
    () => walletFunding(wallet, "ee".repeat(28)),
    /owner address/,
  );
});
