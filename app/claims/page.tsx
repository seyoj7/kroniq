"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { BrowserWallet } from "@meshsdk/core";
import type { Claim, RewardPositionSummary } from "../../types/api";
import { useWallet } from "../components/shell";
import { postTransaction, walletFunding } from "../lib/lock";
import {
  claimId,
  formatAda,
  listingPreview,
  listingTerms,
} from "../lib/claims";
import "../components/market-state.css";
import "./page.css";

export default function Claims() {
  const { wallet, name, open } = useWallet();
  return (
    <ClaimsWorkspace key={name || "disconnected"} wallet={wallet} open={open} />
  );
}

function ClaimsWorkspace({
  wallet,
  open,
}: {
  wallet: BrowserWallet | null;
  open: () => void;
}) {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [rewards, setRewards] = useState<RewardPositionSummary[]>([]);
  const [showZeroRewards, setShowZeroRewards] = useState(false);
  const [rewardError, setRewardError] = useState("");
  const [rewardPhase, setRewardPhase] = useState("");
  const [page, setPage] = useState(1);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState("All claims");
  const [selected, setSelected] = useState("");
  const [amount, setAmount] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const listingDialog = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState("");
  const [transaction, setTransaction] = useState<{
    hash: string;
    confirmed: boolean;
    action: "list" | "cancel" | "redeem" | "collect" | "claim-rewards";
    claim: string;
  } | null>(null);
  const [redeemPhase, setRedeemPhase] = useState("");
  const [redeemError, setRedeemError] = useState("");
  const [cancelPhase, setCancelPhase] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [now, setNow] = useState(Date.now());
  const pending = Boolean(transaction && !transaction.confirmed);
  const zeroRewardPositions = rewards.filter(
    (position) => position.redeemed && BigInt(position.claimable) === 0n,
  );
  const visibleRewardPositions = showZeroRewards
    ? rewards
    : rewards.filter(
        (position) => !position.redeemed || BigInt(position.claimable) > 0n,
      );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!wallet) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    async function load() {
      try {
        if ((await wallet!.getNetworkId()) !== 0)
          throw new Error("Switch your wallet to Preprod and reconnect.");
        const { deserializeAddress } = await import("@meshsdk/core");
        const [used, change, utxos] = await Promise.all([
          wallet!.getUsedAddresses(),
          wallet!.getChangeAddress(),
          wallet!.getUtxos(),
        ]);
        const owners = new Set(
          [...used, change, ...utxos.map((u) => u.output.address)].map(
            (address) => deserializeAddress(address).pubKeyHash,
          ),
        );
        const response = await fetch(`/api/claims?page=${page}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error?.message || "Could not load claims.");
        if (controller.signal.aborted) return;
        const owned = (result.claims as Claim[]).filter((claim) =>
          owners.has(claim.owner),
        );
        setClaims((previous) =>
          page === 1
            ? owned
            : [
                ...previous,
                ...owned.filter(
                  (c) => !previous.some((p) => claimId(p) === claimId(c)),
                ),
              ],
        );
        setNextPage(result.nextPage);
        setLoaded(true);
        try {
          const responses = await Promise.all(
            [...owners].filter(Boolean).map((owner) =>
              fetch(`/api/rewards?owner=${owner}`, {
                signal: controller.signal,
                cache: "no-store",
              }),
            ),
          );
          const results = await Promise.all(
            responses.map((response) => response.json()),
          );
          const failed = responses.findIndex((response) => !response.ok);
          if (failed >= 0)
            throw new Error(
              results[failed].error?.message || "Could not load rewards.",
            );
          if (!controller.signal.aborted) {
            const positions = results.flatMap(
              (entry) => entry.positions as RewardPositionSummary[],
            );
            setRewards(
              positions.filter(
                (position, index) =>
                  positions.findIndex(
                    (other) =>
                      other.registry.txHash === position.registry.txHash &&
                      other.registry.outputIndex ===
                        position.registry.outputIndex &&
                      other.positionIndex === position.positionIndex,
                  ) === index,
              ),
            );
            setRewardError("");
          }
        } catch (failure) {
          if (!controller.signal.aborted)
            setRewardError(
              failure instanceof Error
                ? failure.message
                : "Could not load rewards.",
            );
        }
      } catch (failure) {
        if (!controller.signal.aborted)
          setLoadError(
            failure instanceof Error
              ? failure.message
              : "Could not load claims.",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [wallet, page, revision]);

  function refresh() {
    setClaims([]);
    setRewards([]);
    setLoaded(false);
    setNextPage(null);
    setSelected("");
    setPage(1);
    setRevision((value) => value + 1);
  }

  useEffect(() => {
    if (!transaction || transaction.confirmed) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const response = await fetch(
          `/api/transactions/status?hash=${transaction!.hash}`,
          { cache: "no-store" },
        );
        const result = await response.json();
        if (active && response.ok && result.status === "confirmed") {
          setTransaction({ ...transaction!, confirmed: true });
          if (transaction!.action === "list")
            setPhase("Listing confirmed on Preprod.");
          else if (transaction!.action === "cancel")
            setCancelPhase(
              "Listing cancelled on Preprod. The claim remains locked until maturity.",
            );
          else if (transaction!.action === "redeem")
            setRedeemPhase("Redemption confirmed on Preprod.");
          else setRewardPhase("Reward transaction confirmed on Preprod.");
          refresh();
          return;
        }
      } catch {
        /* Retry without treating an unknown transaction as failed. */
      }
      if (active) timer = setTimeout(check, 10000);
    }
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [transaction]);

  const eligible = claims.filter(
    (claim) => claim.listingPrice === null && claim.maturity > now,
  );
  const chosen = eligible.find((claim) => claimId(claim) === selected);
  let preview: ReturnType<typeof listingPreview> | null = null;
  let previewError = "";
  if (chosen && amount && price) {
    try {
      preview = listingPreview(chosen, amount, price, now);
    } catch (failure) {
      previewError =
        failure instanceof Error
          ? failure.message
          : "Check the listing amounts.";
    }
  }
  const status = (claim: Claim) =>
    claim.maturity <= now
      ? "Redeemable"
      : claim.listingPrice !== null
        ? "Listed"
        : "Active";
  const visible = claims.filter(
    (claim) =>
      tab === "All claims" ||
      (tab === "Redeemable" ? claim.maturity <= now : claim.maturity > now),
  );
  const total = (predicate: (claim: Claim) => boolean) =>
    formatAda(
      claims
        .filter(predicate)
        .reduce((sum, claim) => sum + BigInt(claim.principal), 0n)
        .toString(),
    );

  async function listClaim(event: React.FormEvent) {
    event.preventDefault();
    if (!wallet) {
      open();
      return;
    }
    if (sending.current || pending) return;
    setError("");
    if (!chosen) {
      setError("Select an eligible claim to list.");
      return;
    }
    sending.current = true;
    setBusy(true);
    setTransaction(null);
    try {
      const terms = listingTerms(chosen, amount, price);
      setPhase("Preparing your listing…");
      const funding = await walletFunding(wallet, chosen.owner);
      const built = await postTransaction<{
        unsignedTx: string;
        txHash: string;
        receipt: string;
      }>("build", {
        action: "list",
        ...funding,
        claim: { txHash: chosen.txHash, outputIndex: chosen.outputIndex },
        ...terms,
      });
      setPhase("Approve the listing in your wallet.");
      const witnesses = await wallet.signTx(built.unsignedTx, true, false);
      const { addWitnesses, resolveTxHash } = await import("@meshsdk/core");
      const signedTx = await addWitnesses(built.unsignedTx, witnesses);
      if (resolveTxHash(signedTx) !== built.txHash)
        throw new Error(
          "The signed transaction differs from the prepared listing.",
        );
      setPhase("Submitting your listing…");
      const submitted = await postTransaction<{ txHash: string }>("submit", {
        signedTx,
        receipt: built.receipt,
      });
      if (submitted.txHash !== built.txHash)
        throw new Error(
          "Unexpected transaction hash. Check your wallet activity before trying again.",
        );
      setTransaction({
        hash: submitted.txHash,
        confirmed: false,
        action: "list",
        claim: claimId(chosen),
      });
      setPhase("Listing submitted. Waiting for confirmation…");
    } catch (failure) {
      setPhase("");
      setError(
        failure instanceof Error
          ? failure.message
          : "The wallet declined the listing or could not complete it.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function cancelClaim(claim: Claim) {
    if (!wallet) {
      open();
      return;
    }
    if (sending.current || pending || claim.listingPrice === null) return;
    sending.current = true;
    setBusy(true);
    setCancelError("");
    setCancelPhase("Preparing your cancellation…");
    setTransaction(null);
    try {
      const funding = await walletFunding(wallet, claim.owner);
      const built = await postTransaction<{
        unsignedTx: string;
        txHash: string;
        receipt: string;
      }>("build", {
        action: "cancel",
        ...funding,
        claim: { txHash: claim.txHash, outputIndex: claim.outputIndex },
      });
      setCancelPhase("Approve the cancellation in your wallet.");
      const witnesses = await wallet.signTx(built.unsignedTx, true, false);
      const { addWitnesses, resolveTxHash } = await import("@meshsdk/core");
      const signedTx = await addWitnesses(built.unsignedTx, witnesses);
      if (resolveTxHash(signedTx) !== built.txHash)
        throw new Error(
          "The signed transaction differs from the prepared cancellation.",
        );
      setCancelPhase("Submitting your cancellation…");
      const submitted = await postTransaction<{ txHash: string }>("submit", {
        signedTx,
        receipt: built.receipt,
      });
      if (submitted.txHash !== built.txHash)
        throw new Error(
          "Unexpected transaction hash. Check your wallet activity before trying again.",
        );
      setTransaction({
        hash: submitted.txHash,
        confirmed: false,
        action: "cancel",
        claim: claimId(claim),
      });
      setCancelPhase("Cancellation submitted. Waiting for confirmation…");
    } catch (failure) {
      setCancelPhase("");
      setCancelError(
        failure instanceof Error
          ? failure.message
          : "The wallet declined the cancellation or could not complete it.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function redeemClaim(claim: Claim) {
    if (!wallet) {
      open();
      return;
    }
    if (sending.current || pending || claim.maturity > Date.now()) return;
    sending.current = true;
    setBusy(true);
    setRedeemError("");
    setRedeemPhase("Preparing your redemption…");
    setTransaction(null);
    try {
      const funding = await walletFunding(wallet, claim.owner);
      const built = await postTransaction<{
        unsignedTx: string;
        txHash: string;
        receipt: string;
      }>("build", {
        action: "redeem",
        ...funding,
        claim: { txHash: claim.txHash, outputIndex: claim.outputIndex },
      });
      setRedeemPhase("Approve the redemption in your wallet.");
      const witnesses = await wallet.signTx(built.unsignedTx, true, false);
      const { addWitnesses, resolveTxHash } = await import("@meshsdk/core");
      const signedTx = await addWitnesses(built.unsignedTx, witnesses);
      if (resolveTxHash(signedTx) !== built.txHash)
        throw new Error(
          "The signed transaction differs from the prepared redemption.",
        );
      setRedeemPhase("Submitting your redemption…");
      const submitted = await postTransaction<{ txHash: string }>("submit", {
        signedTx,
        receipt: built.receipt,
      });
      if (submitted.txHash !== built.txHash)
        throw new Error(
          "Unexpected transaction hash. Check your wallet activity before trying again.",
        );
      setTransaction({
        hash: submitted.txHash,
        confirmed: false,
        action: "redeem",
        claim: claimId(claim),
      });
      setRedeemPhase("Redemption submitted. Waiting for confirmation…");
    } catch (failure) {
      setRedeemPhase("");
      setRedeemError(
        failure instanceof Error
          ? failure.message
          : "The wallet declined the redemption or could not complete it.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function rewardAction(
    action: "collect" | "claim-rewards",
    position: RewardPositionSummary,
  ) {
    if (!wallet) {
      open();
      return;
    }
    if (sending.current || pending) return;
    sending.current = true;
    setBusy(true);
    setRewardError("");
    setRewardPhase(
      action === "collect"
        ? "Preparing staking withdrawal…"
        : "Preparing reward payout…",
    );
    setTransaction(null);
    try {
      const funding = await walletFunding(wallet);
      const built = await postTransaction<{
        unsignedTx: string;
        txHash: string;
        receipt: string;
      }>("build", {
        action,
        ...funding,
        registry: position.registry,
        ...(action === "claim-rewards"
          ? { positionIndex: position.positionIndex }
          : {}),
      });
      setRewardPhase("Approve the transaction in your wallet.");
      const witnesses = await wallet.signTx(built.unsignedTx, true, false);
      const { addWitnesses, resolveTxHash } = await import("@meshsdk/core");
      const signedTx = await addWitnesses(built.unsignedTx, witnesses);
      if (resolveTxHash(signedTx) !== built.txHash)
        throw new Error(
          "The signed transaction differs from the prepared reward transaction.",
        );
      setRewardPhase("Submitting reward transaction…");
      const submitted = await postTransaction<{ txHash: string }>("submit", {
        signedTx,
        receipt: built.receipt,
      });
      if (submitted.txHash !== built.txHash)
        throw new Error(
          "Unexpected transaction hash. Check your wallet activity.",
        );
      setTransaction({
        hash: submitted.txHash,
        confirmed: false,
        action,
        claim: `${position.registry.txHash}#${position.positionIndex}`,
      });
      setRewardPhase("Reward transaction submitted. Waiting for confirmation…");
    } catch (failure) {
      setRewardPhase("");
      setRewardError(
        failure instanceof Error
          ? failure.message
          : "The reward transaction failed.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="claims-page">
      <div className="page-heading">
        <div>
          <h1>My claims</h1>
          <p>Manage your claims and listings.</p>
        </div>
        <button
          className="button"
          onClick={refresh}
          disabled={!wallet || loading || busy}
        >
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      <div className="claim-balances">
        {[
          [
            "ACTIVE",
            total((c) => c.maturity > now && c.listingPrice === null),
            "ADA in your unlisted claims",
          ],
          [
            "LISTED",
            total((c) => c.maturity > now && c.listingPrice !== null),
            "ADA offered in your listings",
          ],
          [
            "REDEEMABLE",
            total((c) => c.maturity <= now),
            "ADA that has reached maturity",
          ],
        ].map(([label, value, note]) => (
          <article key={label}>
            <span className="eyebrow">{label}</span>
            <h2>
              {loaded ? value : "—"} <small>ADA</small>
            </h2>
            <p>{note}</p>
          </article>
        ))}
      </div>
      <p className="claim-balance-note">
        Balances reflect loaded claims. Load more to include the next chain
        page.
      </p>
      <div className="claims-layout">
        <section className="market-panel owned-claims">
          <div className="panel-heading">
            <div>
              <h2>
                Your claims{" "}
                {loaded && <span className="claim-count">{claims.length}</span>}
              </h2>
              <p>Manage ownership, reservations, and maturity.</p>
            </div>
            <div className="filter-tabs" aria-label="Claim status">
            {["All claims", "Active", "Redeemable"].map((filter) => (
              <button
                key={filter}
                aria-pressed={tab === filter}
                className={tab === filter ? "selected" : ""}
                onClick={() => setTab(filter)}
              >
                {filter}
              </button>
            ))}
            </div>
            <Link href="/stake" className="claim-create-link">
              Stake ↗
            </Link>
          </div>
          {loadError && (
            <div className="claim-load-error" role="alert">
              {loadError}{" "}
              <button
                className="button"
                onClick={() => setRevision((value) => value + 1)}
                disabled={loading}
              >
                Try again
              </button>
            </div>
          )}
          {cancelError && (
            <p className="claim-action-message error" role="alert">
              {cancelError}
            </p>
          )}
          {cancelPhase && (
            <p className="claim-action-message" role="status">
              {cancelPhase}
            </p>
          )}
          {redeemError && (
            <p className="claim-action-message error" role="alert">
              {redeemError}
            </p>
          )}
          {redeemPhase && (
            <p className="claim-action-message" role="status">
              {redeemPhase}
            </p>
          )}
          <div className="claim-table-scroll">
            <div className="claim-table-header">
              <span>CLAIM</span>
              <span>PRINCIPAL</span>
              <span>MATURITY</span>
              <span>STATUS / ACTION</span>
            </div>
            <div className="claim-table-body">
              {visible.map((claim) => {
                const state = status(claim);
                const claimKey = claimId(claim);
                return (
                  <div className="claim-row" key={claimKey}>
                    <div className="claim-cell" data-label="Claim">
                      <strong>Claim #{claim.outputIndex + 1}</strong>
                      <span title={claimKey}>
                        {claim.staking
                          ? "Staked position"
                          : "Principal-only position"}{" "}
                        #{claim.outputIndex + 1}
                      </span>
                    </div>
                    <div className="claim-cell" data-label="Principal">
                      <strong>
                        {formatAda(claim.principal)} <small>ADA</small>
                      </strong>
                      {claim.staking && (
                        <span>
                          {formatAda(claim.staking.accruedRewards)} ADA
                          collected rewards
                        </span>
                      )}
                    </div>
                    <div className="claim-cell" data-label="Maturity">
                      <strong>
                        {new Date(claim.maturity).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </strong>
                      <span>
                        {state === "Redeemable"
                          ? claim.listingPrice !== null
                            ? "Listing expired · redeemable"
                            : "Maturity reached"
                          : "Awaiting maturity"}
                      </span>
                    </div>
                    <div className="claim-cell claim-status-cell">
                      <span className="claim-badge">{state}</span>
                      {claim.listingPrice !== null && claim.maturity > now && (
                        <button
                          className="claim-cancel"
                          title="Remove the listing without unlocking the claim"
                          disabled={busy || pending}
                          onClick={() => void cancelClaim(claim)}
                        >
                          {transaction?.action === "cancel" &&
                          transaction.claim === claimKey &&
                          pending
                            ? "Pending"
                            : "Cancel"}
                        </button>
                      )}
                      {state === "Redeemable" ? (
                        <button
                          className="claim-redeem"
                          disabled={busy || pending}
                          onClick={() => void redeemClaim(claim)}
                        >
                          {transaction?.action === "redeem" &&
                          transaction.claim === claimKey &&
                          pending
                            ? "Pending"
                            : "Redeem"}
                        </button>
                      ) : state === "Active" ? (
                        <button
                          className="claim-list-action"
                          disabled={busy || pending}
                          onClick={() => {
                            setSelected(claimKey);
                            setAmount(formatAda(claim.principal));
                            setPrice("");
                            setError("");
                            document
                              .getElementById("list-claim-heading")
                              ?.scrollIntoView({
                                behavior: "smooth",
                                block: "center",
                              });
                          }}
                        >
                          List claim
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
              {!wallet && (
                <div className="empty-state">
                  <h3>Your claims start here</h3>
                  <p>
                    Connect your Preprod wallet to view and list your claims.
                  </p>
                  <button className="button primary" onClick={open}>
                    Connect wallet
                  </button>
                </div>
              )}
              {wallet && !visible.length && (
                <div className="empty-state">
                  <h3>
                    {loading
                      ? "Loading your claims…"
                      : loadError
                        ? "Claims could not be loaded"
                        : "No claims on this page"}
                  </h3>
                  <p>
                    {!loading && !loadError
                      ? "Stake ADA, choose another filter, or load the next chain page."
                      : "Your claims are read from Cardano Preprod."}
                  </p>
                </div>
              )}
            </div>
          </div>
          <div className="panel-footer">
            <span>
              {wallet
                ? `${visible.length} owned claims shown`
                : "Connect your wallet to view ownership"}
            </span>
            <div className="claim-pagination">
              <button
                onClick={refresh}
                disabled={!wallet || page === 1 || loading || busy}
              >
                First page
              </button>
              <button
                onClick={() => nextPage && setPage(nextPage)}
                disabled={!nextPage || loading || busy}
              >
                Next claims page →
              </button>
            </div>
          </div>
        </section>
        <aside className="listing-panel">
          <div className="eyebrow">ACCESS LIQUIDITY</div>
          <h2 id="list-claim-heading">List a claim</h2>
          <p>Sell all or part of an unlisted claim.</p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!wallet) {
                open();
                return;
              }
              if (!preview || busy || pending) return;
              setError("");
              setPhase("");
              if (transaction?.confirmed) setTransaction(null);
              listingDialog.current?.showModal();
            }}
          >
            <label htmlFor="owned-claim">Owned claim</label>
            <select
              id="owned-claim"
              value={chosen ? selected : ""}
              disabled={!wallet || busy || pending}
              onChange={(event) => {
                setSelected(event.target.value);
                setAmount("");
                setPrice("");
                setError("");
              }}
            >
              <option value="">Select an eligible claim</option>
              {eligible.map((claim) => (
                <option value={claimId(claim)} key={claimId(claim)}>
                  {formatAda(claim.principal)} ADA ·{" "}
                  {new Date(claim.maturity).toLocaleDateString()} ·{" "}
                  {claim.txHash.slice(0, 6)}#{claim.outputIndex}
                </option>
              ))}
            </select>
            <div className="available-principal">
              <span>Available to list</span>
              <strong>{chosen ? formatAda(chosen.principal) : "—"} ADA</strong>
            </div>
            <div className="listing-label">
              <label htmlFor="list-amount">Amount to list</label>
              <button
                type="button"
                disabled={!chosen || busy || pending}
                onClick={() => chosen && setAmount(formatAda(chosen.principal))}
              >
                Use max
              </button>
            </div>
            <div className="listing-amount">
              <input
                id="list-amount"
                inputMode="decimal"
                placeholder="0.00"
                required
                value={amount}
                disabled={!chosen || busy || pending}
                onChange={(event) => setAmount(event.target.value)}
              />
              <span>ADA</span>
            </div>
            <label htmlFor="list-price">Total asking price</label>
            <div className="listing-amount">
              <input
                id="list-price"
                inputMode="decimal"
                placeholder="0.00"
                required
                value={price}
                disabled={!chosen || busy || pending}
                onChange={(event) => setPrice(event.target.value)}
              />
              <span>ADA</span>
            </div>
            {previewError && (
              <p className="listing-preview-error" role="alert">
                {previewError}
              </p>
            )}
            <button
              type={wallet ? "submit" : "button"}
              className="button primary listing-submit"
              disabled={Boolean(wallet) && (!preview || busy || pending)}
              onClick={!wallet ? open : undefined}
            >
              {wallet ? "Preview listing" : "Connect wallet to list"}
            </button>
            {transaction?.action === "list" && (
              <button
                type="button"
                className="button listing-submit"
                onClick={() => listingDialog.current?.showModal()}
              >
                View listing status
              </button>
            )}
            <dialog
              ref={listingDialog}
              className="listing-dialog"
              aria-labelledby="listing-dialog-title"
              onCancel={(event) => {
                if (busy) event.preventDefault();
              }}
            >
              <div className="dialog-heading">
                <h2 id="listing-dialog-title">Listing preview</h2>
                <button
                  type="button"
                  className="close-button"
                  aria-label="Close listing preview"
                  disabled={busy}
                  onClick={() => listingDialog.current?.close()}
                >
                  ×
                </button>
              </div>
              {preview && (
                <div className="listing-preview" aria-live="polite">
                  <div>
                    <span>Claim offered for sale</span>
                    <b>{formatAda(preview.amount)} ADA</b>
                  </div>
                  <div>
                    <span>Asking price</span>
                    <b>{formatAda(preview.price)} ADA</b>
                  </div>
                  {BigInt(preview.remaining) > 0n && (
                    <div>
                      <span>Claim you keep</span>
                      <b>{formatAda(preview.remaining)} ADA</b>
                    </div>
                  )}
                  <p>
                    If bought, you receive {formatAda(preview.price)} ADA and
                    the buyer can redeem {formatAda(preview.amount)} ADA at
                    maturity. The buyer saves {formatAda(preview.buyerSavings)}{" "}
                    ADA. Listing itself does not pay you. For a staked claim,
                    the buyer also receives its share of rewards already earned
                    and earned later.
                  </p>
                </div>
              )}
              {previewError && (
                <p className="listing-preview-error" role="alert">
                  {previewError}
                </p>
              )}
              <p className="listing-help">
                Price must be below the listed amount. Fees are separate.
                Partial listings must leave both claims above the network
                minimum.
              </p>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              {phase && (
                <p role="status" className="listing-status">
                  {phase}
                </p>
              )}
              {transaction?.action === "list" && (
                <p className="listing-tx">Transaction: {transaction.hash}</p>
              )}
              {!wallet ? (
                <button
                  type="button"
                  className="button primary listing-submit"
                  onClick={open}
                >
                  Connect wallet to list
                </button>
              ) : (
                <button
                  type="button"
                  className="button primary listing-submit"
                  disabled={
                    !preview ||
                    busy ||
                    pending ||
                    transaction?.action === "list"
                  }
                  onClick={listClaim}
                >
                  {busy
                    ? "Waiting for transaction…"
                    : pending
                      ? "Awaiting confirmation"
                      : "List claim ↗"}
                </button>
              )}
            </dialog>
            {wallet && loaded && !eligible.length && (
              <p className="listing-help">
                No eligible claims loaded. Load more claims or create a new
                lock.
              </p>
            )}
          </form>
        </aside>
      </div>
      {wallet && (rewards.length > 0 || rewardError || rewardPhase) && (
        <section
          className="reward-positions"
          aria-labelledby="reward-positions-title"
        >
          <div className="panel-heading">
            <div>
              <h2 id="reward-positions-title">Staking rewards</h2>
              <p>
                Actual test ADA credited by the delegated pool. Epochs last
                about five days; the first rewards usually take 15–20 days, and
                final rewards may arrive after maturity. Redeeming your
                principal does not remove reward tracking; positions stay here
                until any final rewards are collected and claimed.
              </p>
            </div>
          </div>
          {rewardError && (
            <p className="claim-action-message error" role="alert">
              {rewardError}
            </p>
          )}
          {rewardPhase && (
            <p className="claim-action-message" role="status">
              {rewardPhase}
            </p>
          )}
          {zeroRewardPositions.length > 0 && (
            <button
              type="button"
              className="button reward-zero-toggle"
              aria-expanded={showZeroRewards}
              onClick={() => setShowZeroRewards((shown) => !shown)}
            >
              {showZeroRewards ? "Hide" : "Show"} {zeroRewardPositions.length}{" "}
              redeemed{" "}
              {zeroRewardPositions.length === 1 ? "position" : "positions"} with
              0 claimable ADA
            </button>
          )}
          <div className="reward-position-list">
            {visibleRewardPositions.map((position) => (
              <div
                className="reward-position"
                key={`${position.lock.txHash}#${position.positionIndex}`}
              >
                <div>
                  <strong>{formatAda(position.principal)} ADA share</strong>
                  <span>
                    {position.redeemed
                      ? BigInt(position.claimable) > 0n
                        ? "Principal redeemed · rewards ready to claim"
                        : "Principal redeemed · waiting for claimable rewards"
                      : "Principal still locked"}
                  </span>
                </div>
                <div>
                  <strong>{formatAda(position.earned)} ADA earned</strong>
                  <span>{formatAda(position.paid)} ADA paid</span>
                </div>
                <div className="reward-position-actions">
                  <button
                    className="button"
                    disabled={busy || pending}
                    onClick={() => void rewardAction("collect", position)}
                  >
                    Collect epoch rewards
                  </button>
                  <button
                    className="button primary"
                    disabled={
                      busy || pending || BigInt(position.claimable) === 0n
                    }
                    onClick={() => void rewardAction("claim-rewards", position)}
                  >
                    Claim {formatAda(position.claimable)} ADA
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
      <p className="claim-staking-notice">
        Staked claims earn actual Preprod pool rewards when the pool produces
        them. Rewards follow the claim through sales and can arrive after
        maturity. Older principal-only claims remain redeemable without staking
        rewards.
      </p>
    </div>
  );
}
