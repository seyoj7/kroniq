import { test } from "node:test";
import assert from "node:assert/strict";
import { serializeData } from "@meshsdk/core";
import { currentStakedClaim, stakedClaimsPage } from "../backend/staked-claims.ts";
import { rewardsPage } from "../backend/rewards.ts";
import { initialRegistry, registryData, stakedClaimData, stakingScripts } from "../backend/staking.ts";
import { owner } from "./fixtures.mts";

test("staked claims and rewards are discovered through their registered addresses", async () => {
  const originalFetch = globalThis.fetch;
  const previousUrl = process.env.BLOCKFROST_BASE_URL;
  const previousKey = process.env.DEMETER_API_KEY;
  const previousPool = process.env.STAKING_POOL_ID;
  process.env.BLOCKFROST_BASE_URL = "https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0";
  process.env.DEMETER_API_KEY = "blockfrostexample123";
  process.env.STAKING_POOL_ID = "pool1g92qpc3t67lyecv0hrkllwua2q59sgyjs82v69s3ccenjc99cnc";
  try {
    const lock = { txHash: "ab".repeat(32), outputIndex: 0 };
    const txHash = "cd".repeat(32);
    const scripts = stakingScripts(lock);
    const state = initialRegistry(lock, owner, "100000000", Date.now() + 600000, scripts.beaconPolicy, scripts.stakeHash);
    const common = { tx_hash: txHash, data_hash: null, reference_script_hash: null };
    const registry = { ...common, address: scripts.registryAddress, output_index: 0,
      amount: [{ unit: "lovelace", quantity: "5000000" }, { unit: scripts.beaconUnit, quantity: "1" }],
      inline_datum: serializeData(registryData(state)) };
    const claim = { ...common, address: scripts.claimAddress, output_index: 1,
      amount: [{ unit: "lovelace", quantity: state.originalPrincipal }],
      inline_datum: serializeData(stakedClaimData(state, state.positions[0])) };
    let spent = false;
    let accountPool: string | null = scripts.pool.id;
    let historyPool: string | null = null;
    globalThis.fetch = async (url) => {
      const path = new URL(String(url)).pathname;
      if (path.endsWith(`/addresses/${scripts.registryAddress}/utxos`)) return Response.json([registry]);
      if (path.endsWith(`/addresses/${scripts.claimAddress}/utxos`)) return Response.json(spent ? [] : [claim]);
      if (path.endsWith(`/accounts/${scripts.rewardAddress}`)) return Response.json({ pool_id: accountPool });
      if (path.endsWith(`/accounts/${scripts.rewardAddress}/delegations`)) return Response.json(historyPool ? [{ pool_id: historyPool }] : []);
      throw new Error(`Unexpected provider path: ${path}`);
    };
    const page = await stakedClaimsPage(1);
    assert.equal(page.claims.length, 1);
    assert.equal(page.claims[0].owner, owner);
    assert.equal((await currentStakedClaim({ txHash, outputIndex: 1 })).claim.txHash, txHash);
    assert.equal((await rewardsPage(owner)).positions.length, 1);
    accountPool = null;
    assert.equal((await stakedClaimsPage(1)).claims.length, 0);
    historyPool = scripts.pool.id;
    assert.equal((await stakedClaimsPage(1)).claims.length, 1);
    spent = true;
    assert.equal((await stakedClaimsPage(1)).claims.length, 0);
    await assert.rejects(currentStakedClaim({ txHash, outputIndex: 1 }), /no longer available/);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousUrl === undefined) delete process.env.BLOCKFROST_BASE_URL; else process.env.BLOCKFROST_BASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.DEMETER_API_KEY; else process.env.DEMETER_API_KEY = previousKey;
    if (previousPool === undefined) delete process.env.STAKING_POOL_ID; else process.env.STAKING_POOL_ID = previousPool;
  }
});
