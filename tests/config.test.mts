import { test } from "node:test";
import assert from "node:assert/strict";
import { contractConfig } from "../backend/config.ts";

test("blueprint resolves to the Aiken script hash and testnet address", () => {
  assert.equal(
    contractConfig().hash,
    "ab27269a36d8c400cd8450791035d2d1bf6d67fa17dcb633eb169b64",
  );
  assert.equal(
    contractConfig().address,
    "addr_test1wz4jwf56xmvvgqxds3g8jyp46tgm7mt8lgtaed3navtfkeqyq3d42",
  );
});
