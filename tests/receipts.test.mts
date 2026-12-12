import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReceipt, verifyReceipt } from "../backend/receipts.ts";
import { now, ref } from "./fixtures.mts";

test("receipts bind transaction body and expire", () => {
  const receipt = buildReceipt(ref.txHash, now + 1000);
  verifyReceipt(receipt, ref.txHash, now);
  assert.throws(() => verifyReceipt(receipt, "dd".repeat(32), now), /differs/);
  assert.throws(
    () => verifyReceipt(receipt, ref.txHash, now + 1000),
    /expired/,
  );
  assert.throws(() => verifyReceipt("e30.invalid", ref.txHash, now), /receipt/);
});
