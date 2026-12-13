# Kroniq

**Lock test ADA until a chosen date, then keep or sell the right to redeem it.**

Kroniq is a staking liquidity protocol on Cardano that lets users trade time-locked staking positions without issuing liquid staking tokens. A user locks ADA in a Plutus contract and receives an on-chain claim recorded by a script output. Before maturity, the owner can list all or part of that claim at a fixed price. A buyer pays the seller, takes ownership of the claim, and can redeem its principal when the original lock matures. Each stake delegates to a Preprod pool, so the current claim holders can receive their share of the lock's actual staking rewards.

## Why Kroniq

Fixed-term staking keeps test ADA locked until maturity. Kroniq's marketplace lets a holder list all or part of the claim before then: a sale gives the seller early liquidity, while the buyer gets a discounted right to redeem the listed principal plus its share of actual staking rewards, including rewards accrued before purchase. The original maturity stays the same.

Kroniq issues **no liquid staking tokens (LSTs)** to users. Claim ownership and terms live in on-chain datums; a one-shot beacon token stays in each lock's internal reward registry. Early liquidity depends on buyers accepting a listing, and Kroniq currently runs on **Cardano Preprod with test ADA only**.

## How it works

1. **Stake.** Connect a CIP-30 wallet on Preprod, choose an amount and maturity, and approve a transaction that locks test ADA. The stake registers and delegates a separate stake credential for that lock.
2. **List.** Before maturity, offer the whole claim or a portion for a fixed price below its principal. A partial listing leaves the remainder with the seller.
3. **Buy.** The buyer pays the listed price to the seller and receives the claim. The locked principal and maturity stay the same.
4. **Redeem.** At or after maturity, the current owner redeems the claim's principal. An owner can also cancel an active listing.
5. **Collect rewards.** For staked claims, anyone with a funded Preprod wallet can move available epoch rewards into that lock's registry. After redeeming principal, a claim holder can withdraw their recorded share of those rewards. Later rewards can be collected and claimed separately.

## What the contracts enforce

| Rule              | Effect                                                                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ownership         | Listing, cancellation, and redemption require the claim owner's signature; purchase requires the buyer's signature.                                      |
| Original maturity | Listings and purchases must complete before maturity. Principal redemption must happen at or after it. Trading does not reset the date.                  |
| Principal         | Claim outputs retain their exact ADA principal. A partial listing splits it between two claims without creating or losing principal.                     |
| Fixed price       | A listing price must be positive and lower than the principal being sold. A purchase must pay the seller.                                                |
| Claim identity    | Continuation outputs point to the consumed claim, so each transition is tied to its source.                                                              |
| Reward accounting | New staked locks have a unique on-chain registry and stake credential. The registry tracks claim positions, collected rewards, redemptions, and payouts. |

The app checks the live network minimum for each claim output. Fees, collateral, registry ADA, and the stake-registration deposit require additional test ADA from the wallet.

## Inside the app

| Page            | What you can do                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Overview**    | See the claim model and the path from locking to redemption.                                                        |
| **Stake**       | Choose a principal and maturity, preview the transaction, then create a delegated claim.                            |
| **Marketplace** | Browse listed claims and buy one with a connected wallet.                                                           |
| **My claims**   | View owned claims, list all or part of one, cancel a listing, redeem matured principal, and manage staking rewards. |
| **Activity**    | See confirmed Kroniq transactions involving addresses in the connected wallet.                                      |

The wallet signs transactions locally. The server builds an unsigned transaction from current Preprod UTxOs, returns a short-lived receipt tied to its transaction hash, and submits the signed transaction after verifying that receipt. The UI then checks for confirmation.

## Architecture

```text
CIP-30 wallet ── Next.js app ── API / transaction builder ── Demeter Blockfrost ── Cardano Preprod
     │                               │
     └──── signs prepared tx ────────┘
                                     │
                         Aiken Plutus V3 validators
                         staked claims / registry / stake rewards
```

The backend reads and verifies live script outputs, builds transactions with Mesh, and queries Preprod through a server-only Demeter API key. The Aiken validators independently enforce claim transitions and reward-registry updates on-chain. The app does not mint a tradable claim token; a one-shot beacon identifies each new lock's internal reward registry.

## Contract and backend internals

**Staked claim transitions.** [`contract/validators/staked_claims.ak`](contract/validators/staked_claims.ak) requires a claim spend to include its matching registry. [`contract/validators/reward_registry.ak`](contract/validators/reward_registry.ak) checks the resulting claim positions and payouts. A partial listing preserves the original principal and maturity across both outputs. Buying requires the buyer's signature and a tagged payment to the seller; redemption requires maturity, the owner's signature, and a tagged principal payout.

**Reward registry.** The registry keeps one beacon-backed accounting record per lock. Credited rewards must equal a real stake withdrawal. A reward payout must go to the recorded position owner after principal redemption, and paid amounts remain in the registry datum to prevent duplicate claims. [`contract/validators/stake_rewards.ak`](contract/validators/stake_rewards.ak) binds each lock's stake credential to its selected pool and registry.

**Transaction construction.** [`backend/transactions.ts`](backend/transactions.ts) verifies wallet input references against live UTxOs and dispatches stake and reward actions. [`backend/staking-transactions.ts`](backend/staking-transactions.ts) creates the staked lock's claim, registry, one-shot beacon, and delegation certificate in one transaction. It also builds claim moves and reward transactions with Mesh using current protocol parameters. Claim values are checked against the network's minimum ADA requirement before the unsigned transaction is returned.

```ts
const available = await addressOutputs(request.changeAddress);
const payerInputs = selectWalletInputs(request, available);
if (request.action === "stake") return buildStakedLock(request, payerInputs);
if (request.action === "collect" || request.action === "claim-rewards")
  return buildRewardTransaction(request, payerInputs);
```

**Build and submit checks.** [`backend/handlers.ts`](backend/handlers.ts) validates request shape and Preprod network state before calling the builder. [`backend/receipts.ts`](backend/receipts.ts) signs a short-lived receipt containing the built transaction hash and expiry. On submission, the backend recomputes the hash from signed CBOR and verifies the receipt, so a wallet cannot replace the transaction body after the server builds it. Provider errors are returned as fixed messages to avoid exposing credentials.

Amounts use decimal lovelace strings, maturities use POSIX milliseconds, and claims are identified by `{ txHash, outputIndex }`. The backend reads claim and registry state from Preprod rather than trusting values supplied by the browser.

## Built with

| Layer                   | Technology                                |
| ----------------------- | ----------------------------------------- |
| Application             | Next.js 16, React 19, TypeScript          |
| Wallet and transactions | CIP-30 wallets, Mesh SDK                  |
| Contracts               | Aiken, Plutus V3                          |
| Chain data              | Demeter Blockfrost API                    |
| Network                 | Cardano Preprod, network magic 1          |
| Asset                   | Test ADA, with amounts stored in lovelace |

## Run locally

1. Install Node.js and dependencies with `npm ci`.
2. Copy `.env.example` to `.env` and set `DEMETER_API_KEY` for the configured Preprod endpoint. Keep the key on the server. `STAKING_POOL_ID` is optional; the code supplies a Preprod default.
3. Start the app with `npm run dev`, then open `http://localhost:3000`.
4. Connect a CIP-30 wallet set to Preprod and fund it with test ADA for principal, network fees, collateral, registry output, and stake registration.

For a production deployment, set a stable `TX_BUILD_SECRET` of at least 32 characters so build receipts remain valid across instances. The committed `contract/plutus.json` supplies the compiled validators. To rebuild and export the contract artifacts, install Aiken v1.1.24 and run `npm run contract:build`; that command checks formatting and contract tests before writing artifacts. It does not deploy a contract.

## Current scope

Kroniq runs on **Preprod with test ADA only**. Stakes use delegated claims and reward accounting. Claim ownership is represented by script UTxOs, not wallet-held claim tokens.

Rewards depend on the selected pool and Cardano epoch distribution. They may be zero or arrive after maturity. The app currently does not reclaim the stake-registration deposit. Activity shows confirmed matching transactions from the wallet addresses it scans; it is not a pending-transaction feed.
