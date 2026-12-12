import { test } from "node:test";
import assert from "node:assert/strict";
import { core } from "@meshsdk/core";
import { parseBuild, lovelace } from "../backend/data.ts";
import { adaToLovelace } from "../app/lib/lock.ts";
import { address, now, owner, ref, request } from "./fixtures.mts";

test("lock amount conversion preserves exact lovelace", () => {
  assert.equal(adaToLovelace("10"), "10000000");
  assert.equal(adaToLovelace("0.000001"), "1");
  assert.equal(adaToLovelace("123456789.123456"), "123456789123456");
  assert.throws(() => adaToLovelace("0.0000001"));
  assert.throws(() => adaToLovelace("0"));
});

test("API rejects unsafe amounts, duplicate inputs and mainnet addresses", () => {
  for (const value of [1, "0", "-1", "1.1", "45000000000000001"])
    assert.throws(() => lovelace(value));
  assert.throws(() => parseBuild(request("buy", { walletInputs: [ref, ref] })));
  assert.throws(() =>
    parseBuild(
      request("buy", {
        changeAddress: core.serializeAddress({ pubKeyHash: owner }, 1),
      }),
    ),
  );
  assert.equal(
    parseBuild(request("lock", { principal: "10000000", maturity: now }))
      .principal,
    "10000000",
  );
});
