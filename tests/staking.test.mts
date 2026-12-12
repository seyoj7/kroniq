import { test } from "node:test";
import assert from "node:assert/strict";
import {
  certificate, core, DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, guard, minCoin,
  mint, mConStr0, mConStr1, output, resolveTxHash, serializeData, spend, TxBuilder, validity, withdrawal,
  type TxPart,
} from "@meshsdk/core";
import {
  decodeRegistry, decodeStakedClaim, initialRegistry, registryData,
  stakedClaimData, stakingScripts,
} from "../backend/staking.ts";
import { rewardEntitlement } from "../backend/rewards.ts";
import { paymentData } from "../backend/data.ts";
import { address, owner } from "./fixtures.mts";

test("staked claim and reward registry datums round-trip through CBOR", () => {
  const lock = { txHash: "a1".repeat(32), outputIndex: 2 };
  const scripts = stakingScripts(lock);
  const state = initialRegistry(lock, owner, "100000000", Date.now() + 600000,
    scripts.beaconPolicy, scripts.stakeHash);
  assert.deepEqual(decodeRegistry(serializeData(registryData(state))), state);
  assert.deepEqual(decodeStakedClaim(serializeData(stakedClaimData(state, state.positions[0]))), {
    lock, beaconPolicy: scripts.beaconPolicy, originalPrincipal: "100000000",
    owner, maturity: state.maturity, principal: "100000000", listingPrice: null, origin: null,
  });
});

test("late buyer receives the claim's full accrued share, including rounding", () => {
  const principal = ["60000000", "40000000"];
  assert.equal(rewardEntitlement(principal, 0, "11"), 6n);
  assert.equal(rewardEntitlement(principal, 1, "11"), 5n);
});

test("Mesh builds and locally evaluates staked lock registration", async () => {
  const seed = { input: { txHash: "a2".repeat(32), outputIndex: 0 }, output: {
    address, amount: [{ unit: "lovelace", quantity: "500000000" }],
  } };
  const lock = seed.input;
  const scripts = stakingScripts(lock);
  const state = initialRegistry(lock, owner, "100000000", Date.now() + 600000,
    scripts.beaconPolicy, scripts.stakeHash);
  const datum = registryData(state);
  let registryAda = 2000000n;
  const registry = () => output({ address: scripts.registryAddress,
    value: { lovelace: registryAda, [scripts.beaconUnit]: 1n },
    datum: { type: "inline", data: datum }, label: "registry" });
  registryAda = minCoin(registry(), DEFAULT_PROTOCOL_PARAMETERS);
  const parts: TxPart[] = [
    registry(),
    output({ address: scripts.claimAddress, value: { lovelace: 100000000n },
      datum: { type: "inline", data: stakedClaimData(state, state.positions[0]) }, label: "claim" }),
    spend.pubKey({ utxo: seed }),
    mint.plutus({ script: scripts.beaconScript,
      assets: { [scripts.beaconUnit.slice(56)]: 1n }, redeemer: { data: 0 } }),
    certificate.stakeVoteRegistrationAndDelegation({ stake: scripts.rewardAddress,
      pool: scripts.pool.id, drep: "alwaysAbstain",
      deposit: BigInt(DEFAULT_PROTOCOL_PARAMETERS.keyDeposit),
      witness: { plutus: scripts.stakeScript, redeemer: { data: 0 } } }),
    guard.pubKey({ keyHash: owner }),
    validity({ until: Date.now() + 300000 }),
  ];
  const builder = new TxBuilder({ network: "preprod", params: DEFAULT_PROTOCOL_PARAMETERS,
    costModels: [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST] });
  const built = await builder.build(parts, { payer: { changeAddress: address, utxos: [seed] } });
  assert.equal(resolveTxHash(built.tx), built.txHash);
  assert.equal(built.outputs[0]?.label, "registry");
  assert.equal(built.outputs[1]?.label, "claim");
});

test("Mesh builds and locally evaluates a delegated reward withdrawal", async () => {
  const lock = { txHash: "b1".repeat(32), outputIndex: 0 };
  const scripts = stakingScripts(lock);
  const original = initialRegistry(lock, owner, "100000000", Date.now() + 600000,
    scripts.beaconPolicy, scripts.stakeHash);
  const credited = { ...original, totalRewards: "5000000" };
  const input = { input: { txHash: "b2".repeat(32), outputIndex: 0 }, output: {
    address: scripts.registryAddress,
    amount: [{ unit: "lovelace", quantity: "5000000" },
      { unit: scripts.beaconUnit, quantity: "1" }],
    plutusData: serializeData(registryData(original)),
  } };
  const payer = { input: { txHash: "b3".repeat(32), outputIndex: 0 }, output: {
    address, amount: [{ unit: "lovelace", quantity: "100000000" }],
  } };
  const parts: TxPart[] = [
    output({ address: scripts.registryAddress,
      value: { lovelace: 10000000n, [scripts.beaconUnit]: 1n },
      datum: { type: "inline", data: registryData(credited) }, label: "registry" }),
    spend.plutus({ utxo: input, script: scripts.registryScript,
      datum: "inline", redeemer: { data: mConStr1([]) } }),
    withdrawal.plutus({ script: scripts.stakeScript, amount: 5000000n,
      redeemer: { data: 0 } }),
    validity({ until: Date.now() + 300000 }),
  ];
  const builder = new TxBuilder({ network: "preprod", params: DEFAULT_PROTOCOL_PARAMETERS,
    costModels: [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST] });
  const built = await builder.build(parts, { payer: { changeAddress: address, utxos: [payer] } });
  assert.equal(resolveTxHash(built.tx), built.txHash);
  assert.equal(built.outputs[0]?.label, "registry");
});

test("Mesh evaluates a staked-claim sale with registry continuity", async () => {
  const lock = { txHash: "c1".repeat(32), outputIndex: 0 };
  const scripts = stakingScripts(lock);
  const priorRef = { txHash: "c2".repeat(32), outputIndex: 1 };
  const buyer = "c3".repeat(28);
  const buyerAddress = core.serializeAddress({ pubKeyHash: buyer }, 0);
  const original = initialRegistry(lock, owner, "100000000", Date.now() + 600000,
    scripts.beaconPolicy, scripts.stakeHash);
  original.positions[0].listingPrice = "90000000";
  const nextPosition = { ...original.positions[0], owner: buyer, listingPrice: null,
    origin: priorRef, transactionId: null, outputIndex: 1 };
  const next = { ...original, positions: [nextPosition] };
  const registryInput = { input: { txHash: priorRef.txHash, outputIndex: 0 }, output: {
    address: scripts.registryAddress,
    amount: [{ unit: "lovelace", quantity: "5000000" },
      { unit: scripts.beaconUnit, quantity: "1" }],
    plutusData: serializeData(registryData(original)),
  } };
  const claimInput = { input: priorRef, output: {
    address: scripts.claimAddress,
    amount: [{ unit: "lovelace", quantity: "100000000" }],
    plutusData: serializeData(stakedClaimData(original, original.positions[0])),
  } };
  const payer = { input: { txHash: "c4".repeat(32), outputIndex: 0 }, output: {
    address: buyerAddress, amount: [{ unit: "lovelace", quantity: "200000000" }],
  } };
  const parts: TxPart[] = [
    output({ address: scripts.registryAddress,
      value: { lovelace: 5000000n, [scripts.beaconUnit]: 1n },
      datum: { type: "inline", data: registryData(next) }, label: "registry" }),
    output({ address: scripts.claimAddress, value: { lovelace: 100000000n },
      datum: { type: "inline", data: stakedClaimData(next, nextPosition) }, label: "claim" }),
    output({ address: core.serializeAddress({ pubKeyHash: owner }, 0),
      value: { lovelace: 90000000n },
      datum: { type: "inline", data: paymentData(priorRef) }, label: "payment" }),
    spend.plutus({ utxo: registryInput, script: scripts.registryScript,
      datum: "inline", redeemer: { data: mConStr0([]) } }),
    spend.plutus({ utxo: claimInput, script: scripts.claimScript,
      datum: "inline", redeemer: { data: 0 } }),
    guard.pubKey({ keyHash: buyer }),
    validity({ until: Date.now() + 300000 }),
  ];
  const builder = new TxBuilder({ network: "preprod", params: DEFAULT_PROTOCOL_PARAMETERS,
    costModels: [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST] });
  const built = await builder.build(parts, { payer: { changeAddress: buyerAddress, utxos: [payer] } });
  assert.equal(resolveTxHash(built.tx), built.txHash);
  assert.deepEqual(built.outputs.slice(0, 3).map(item => item.label), ["registry", "claim", "payment"]);
});
