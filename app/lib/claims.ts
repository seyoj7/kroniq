import type { Claim } from "../../types/api";
import { adaToLovelace } from "./lock.ts";

export const claimId = (claim: Claim) => `${claim.txHash}#${claim.outputIndex}`;

export function formatAda(lovelace: string): string {
  const amount = BigInt(lovelace);
  const fraction = (amount % 1000000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${amount / 1000000n}${fraction ? `.${fraction}` : ""}`;
}

export function listingTerms(
  claim: Claim,
  amount: string,
  price: string,
  now = Date.now(),
) {
  if (claim.listingPrice !== null)
    throw new Error(
      "Cancel the existing listing before listing this claim again.",
    );
  if (claim.maturity <= now)
    throw new Error("This claim has matured and cannot be listed.");
  const principal = adaToLovelace(amount);
  const askingPrice = adaToLovelace(price);
  if (BigInt(principal) > BigInt(claim.principal))
    throw new Error("The amount exceeds the claim's available principal.");
  if (BigInt(askingPrice) >= BigInt(principal))
    throw new Error("The asking price must be below the amount you list.");
  return { amount: principal, price: askingPrice };
}

export function listingPreview(
  claim: Claim,
  amount: string,
  price: string,
  now = Date.now(),
) {
  const terms = listingTerms(claim, amount, price, now);
  return {
    ...terms,
    remaining: (BigInt(claim.principal) - BigInt(terms.amount)).toString(),
    buyerSavings: (BigInt(terms.amount) - BigInt(terms.price)).toString(),
  };
}
