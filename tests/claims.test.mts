import { test } from "node:test";
import assert from "node:assert/strict";
import { serializeData } from "@meshsdk/core";
import { contractConfig } from "../backend/config.ts";
import { claimData, decodeClaim } from "../backend/data.ts";
import { verifiedClaim } from "../backend/claims.ts";
import { formatAda, listingPreview, listingTerms } from "../app/lib/claims.ts";
import { claim, now, ref } from "./fixtures.mts";

test("listing form validates eligibility and preserves exact amounts", () => {
  assert.deepEqual(listingTerms(claim, "40", "36", now), {
    amount: "40000000",
    price: "36000000",
  });
  assert.deepEqual(listingPreview(claim, "40", "36", now), {
    amount: "40000000",
    price: "36000000",
    remaining: "60000000",
    buyerSavings: "4000000",
  });
  assert.equal(formatAda("123456789123456"), "123456789.123456");
  assert.throws(() => listingTerms(claim, "101", "90", now), /exceeds/);
  assert.throws(() => listingTerms(claim, "40", "40", now), /below/);
  assert.throws(
    () => listingTerms(claim, "40", "36", claim.maturity),
    /matured/,
  );
  assert.throws(
    () => listingTerms({ ...claim, listingPrice: "1" }, "40", "36", now),
    /existing listing/,
  );
});

test("claim CBOR roundtrips options and integers above JS precision", () => {
  for (const data of [
    claim,
    {
      ...claim,
      principal: "45000000000000000",
      listingPrice: "1234567",
      origin: ref,
    },
  ]) {
    const { txHash, outputIndex, status, ...expected } = data;
    assert.deepEqual(decodeClaim(serializeData(claimData(data))), expected);
  }
});

test("only exact ADA-only script outputs are claims", () => {
  const script = contractConfig().address;
  const utxo = {
    address: script,
    tx_hash: ref.txHash,
    output_index: 0,
    amount: [{ unit: "lovelace", quantity: claim.principal }],
    inline_datum: serializeData(claimData(claim)),
    data_hash: null,
    reference_script_hash: null,
  };
  assert.equal(verifiedClaim(utxo, script, now)?.status, "unlisted");
  assert.equal(verifiedClaim(utxo, script, claim.maturity)?.status, "matured");
  assert.equal(
    verifiedClaim(
      { ...utxo, amount: [{ unit: "lovelace", quantity: "1" }] },
      script,
    ),
    null,
  );
  assert.equal(
    verifiedClaim({ ...utxo, reference_script_hash: "aa" }, script),
    null,
  );
  assert.equal(verifiedClaim({ ...utxo, inline_datum: "00" }, script), null);
});
