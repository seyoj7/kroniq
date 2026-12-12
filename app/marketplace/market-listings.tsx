"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Claim } from "../../types/api";
import { claimId, formatAda } from "../lib/claims";
import { postTransaction, walletFunding } from "../lib/lock";
import { useWallet } from "../components/shell";
import "../components/market-state.css";

export function MarketListings() {
  const { wallet, open } = useWallet();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [purchaseError, setPurchaseError] = useState("");
  const [purchasePhase, setPurchasePhase] = useState("");
  const [buying, setBuying] = useState("");
  const [transaction, setTransaction] = useState<{
    hash: string;
    claim: string;
    confirmed: boolean;
  } | null>(null);
  const sending = useRef(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/marketplace?page=${page}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error?.message || "Could not load listings.");
        if (controller.signal.aborted) return;
        setClaims(result.claims as Claim[]);
        setNextPage(result.nextPage);
      } catch (failure) {
        if (!controller.signal.aborted) {
          setClaims([]);
          setNextPage(null);
          setError(
            failure instanceof Error
              ? failure.message
              : "Could not load listings.",
          );
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [page, revision]);

  const listings = claims.filter(
    (claim) =>
      claim.listingPrice !== null &&
      BigInt(claim.principal) > 0n &&
      claim.maturity > now,
  );
  const pending = Boolean(transaction && !transaction.confirmed);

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
          setPurchasePhase(
            "Purchase confirmed on Preprod. Your claim is now in My claims.",
          );
          refresh();
          return;
        }
      } catch {
        /* Keep polling while confirmation status is unavailable. */
      }
      if (active) timer = setTimeout(check, 10000);
    }
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [transaction]);

  async function buyClaim(claim: Claim) {
    if (!wallet) {
      open();
      return;
    }
    if (sending.current || pending) return;
    if (claim.listingPrice === null || claim.maturity <= Date.now()) {
      setPurchaseError(
        "This listing has reached maturity. Refresh the marketplace.",
      );
      return;
    }
    sending.current = true;
    setBuying(claimId(claim));
    setPurchaseError("");
    setPurchasePhase("Preparing your purchase…");
    setTransaction(null);
    try {
      const funding = await walletFunding(wallet);
      const built = await postTransaction<{
        unsignedTx: string;
        txHash: string;
        receipt: string;
      }>("build", {
        action: "buy",
        ...funding,
        claim: { txHash: claim.txHash, outputIndex: claim.outputIndex },
      });
      setPurchasePhase("Approve the purchase in your wallet.");
      const witnesses = await wallet.signTx(built.unsignedTx, true, false);
      const { addWitnesses, resolveTxHash } = await import("@meshsdk/core");
      const signedTx = await addWitnesses(built.unsignedTx, witnesses);
      if (resolveTxHash(signedTx) !== built.txHash)
        throw new Error(
          "The signed transaction differs from the prepared purchase.",
        );
      setPurchasePhase("Submitting your purchase…");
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
        claim: claimId(claim),
        confirmed: false,
      });
      setPurchasePhase("Purchase submitted. Waiting for confirmation…");
    } catch (failure) {
      setPurchasePhase("");
      setPurchaseError(
        failure instanceof Error
          ? failure.message
          : "The wallet declined the purchase or could not complete it.",
      );
    } finally {
      sending.current = false;
      setBuying("");
    }
  }

  function refresh() {
    setLoading(true);
    setError("");
    setPage(1);
    setRevision((value) => value + 1);
  }

  return (
    <section
      className="market-panel live-listings"
      aria-labelledby="available-claims-heading"
    >
      <div className="panel-heading">
        <div>
          <h2 id="available-claims-heading">Available claims</h2>
          <p>Fixed-price ADA claims with an unchanged maturity.</p>
        </div>
        <button
          className="button"
          onClick={refresh}
          disabled={loading || Boolean(buying) || pending}
        >
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {purchaseError && (
        <p className="purchase-message purchase-error" role="alert">
          {purchaseError}
        </p>
      )}
      {purchasePhase && (
        <p className="purchase-message" role="status">
          {purchasePhase}{" "}
          {transaction?.confirmed && (
            <Link href="/claims">View my claims →</Link>
          )}
        </p>
      )}
      <div className="listings-scroll">
        <div className="market-columns">
          <span>PRINCIPAL</span>
          <span>ASKING PRICE</span>
          <span>DISCOUNT</span>
          <span>MATURITY</span>
          <span>ACTION</span>
        </div>
        <div className="listings-body">
          {listings.map((claim) => {
            const principal = BigInt(claim.principal);
            const price = BigInt(claim.listingPrice!);
            const discountTenths = ((principal - price) * 1000n) / principal;
            return (
              <div className="listing-row" key={claimId(claim)}>
                <div>
                  <strong>{formatAda(claim.principal)} ADA</strong>
                  <small title={claimId(claim)}>
                    {claim.txHash.slice(0, 10)}…#{claim.outputIndex}
                  </small>
                  <small>
                    {claim.staking
                      ? `Staked · ${formatAda(claim.staking.accruedRewards)} ADA collected rewards follow this claim`
                      : "Principal only · no staking rewards"}
                  </small>
                </div>
                <div>
                  <strong>{formatAda(claim.listingPrice!)} ADA</strong>
                  <small>Paid to seller if bought</small>
                </div>
                <div>
                  <strong className="listing-discount">
                    {(Number(discountTenths) / 10).toFixed(1)}%
                  </strong>
                  <small>
                    {formatAda((principal - price).toString())} ADA below face
                    value
                  </small>
                </div>
                <div>
                  <strong>
                    {new Date(claim.maturity).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </strong>
                  <small>Buy before maturity</small>
                </div>
                <div className="listing-action">
                  <button
                    type="button"
                    className="button primary"
                    disabled={Boolean(buying) || pending}
                    onClick={() => void buyClaim(claim)}
                  >
                    {buying === claimId(claim)
                      ? "Preparing…"
                      : transaction?.claim === claimId(claim) && pending
                        ? "Pending"
                        : wallet
                          ? `Buy for ${formatAda(claim.listingPrice!)} ADA`
                          : "Connect to buy"}
                  </button>
                  <small>Price plus network fees</small>
                </div>
              </div>
            );
          })}
          {!loading && !error && !listings.length && (
            <div className="empty-state">
              <h3>No listings on this page</h3>
              <p>
                {nextPage
                  ? "More chain pages are available."
                  : "Listed claims will appear here after confirmation on Preprod."}
              </p>
            </div>
          )}
          {loading && (
            <div className="empty-state">
              <h3>Loading listings…</h3>
              <p>Reading verified claims from Cardano Preprod.</p>
            </div>
          )}
          {error && (
            <div className="empty-state" role="alert">
              <h3>Could not load listings</h3>
              <p>{error}</p>
              <button className="button" onClick={refresh}>
                Try again
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="panel-footer">
        <span>Verified on-chain listings · Preprod</span>
        <div className="listing-pagination">
          <button
            onClick={() => {
              setLoading(true);
              setPage(1);
            }}
            disabled={loading || Boolean(buying) || pending || page === 1}
          >
            First page
          </button>
          <button
            onClick={() => {
              if (nextPage) {
                setLoading(true);
                setPage(nextPage);
              }
            }}
            disabled={loading || Boolean(buying) || pending || !nextPage}
          >
            Next listings page →
          </button>
        </div>
      </div>
    </section>
  );
}
