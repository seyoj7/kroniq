import { test } from "node:test";
import assert from "node:assert/strict";
import { contractConfig } from "../backend/config.ts";
import { touchesKroniq } from "../backend/activity.ts";
import { mergeWalletActivity } from "../app/lib/activity.ts";
import { address } from "./fixtures.mts";

test("wallet activity merges repeated transactions across addresses and pages", () => {
  const older = {
    tx_hash: "aa".repeat(32),
    tx_index: 0,
    block_height: 10,
    block_time: 100,
  };
  const newer = {
    tx_hash: "bb".repeat(32),
    tx_index: 1,
    block_height: 11,
    block_time: 110,
  };
  const first = mergeWalletActivity(
    [],
    [{ address: "address-a", transactions: [older, newer] }],
  );
  const merged = mergeWalletActivity(first, [
    { address: "address-b", transactions: [older] },
  ]);
  assert.deepEqual(
    merged.map((transaction) => transaction.tx_hash),
    [newer.tx_hash, older.tx_hash],
  );
  assert.deepEqual(merged[1].addresses, ["address-a", "address-b"]);
});

test("activity includes transactions that spend from or pay into Kroniq", () => {
  const script = contractConfig().address;
  const wallet = address;
  assert.equal(
    touchesKroniq(
      { inputs: [{ address: wallet }], outputs: [{ address: script }] },
      script,
    ),
    true,
  );
  assert.equal(
    touchesKroniq(
      { inputs: [{ address: script }], outputs: [{ address: wallet }] },
      script,
    ),
    true,
  );
  assert.equal(
    touchesKroniq(
      { inputs: [{ address: wallet }], outputs: [{ address: wallet }] },
      script,
    ),
    false,
  );
});
