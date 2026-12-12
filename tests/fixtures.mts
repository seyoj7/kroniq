import { core } from "@meshsdk/core";
import type { Claim, BuildRequest } from "../types/api.ts";

export const now = 1800000000000;
export const owner = "aa".repeat(28);
export const buyer = "bb".repeat(28);
export const address = core.serializeAddress({ pubKeyHash: owner }, 0);
export const ref = { txHash: "cc".repeat(32), outputIndex: 0 };
export const claim: Claim = {
  ...ref,
  owner,
  maturity: now + 600000,
  principal: "100000000",
  listingPrice: null,
  origin: null,
  status: "unlisted",
};
export const request = (action: BuildRequest["action"], extra = {}): BuildRequest => ({
  action,
  changeAddress: address,
  walletInputs: [ref],
  claim: ref,
  ...extra,
});
