"use client";

import { useEffect, useRef, useState } from "react";
import type { BrowserWallet } from "@meshsdk/core";
import { useWallet } from "../components/shell";
import {
  mergeWalletActivity,
  type AddressTransaction,
  type WalletTransaction,
} from "../lib/activity";
import "../components/market-state.css";

type ActivityPage = {
  transactions: AddressTransaction[];
  nextPage: number | null;
};

export function ActivityHistory() {
  const { wallet, name, open } = useWallet();
  return (
    <WalletHistory key={name || "disconnected"} wallet={wallet} open={open} />
  );
}

function WalletHistory({
  wallet,
  open,
}: {
  wallet: BrowserWallet | null;
  open: () => void;
}) {
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [addressCount, setAddressCount] = useState(0);
  const [page, setPage] = useState(1);
  const [visiblePage, setVisiblePage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(1);
  const activityBody = useRef<HTMLDivElement>(null);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const body = activityBody.current;
    if (!body) return;
    let previousCount = 0;
    const observer = new ResizeObserver(() => {
      const rowHeight = parseFloat(
        getComputedStyle(body).getPropertyValue("--activity-row-height"),
      );
      const count = Math.max(1, Math.floor(body.clientHeight / rowHeight));
      if (count !== previousCount) {
        previousCount = count;
        setRowsPerPage(count);
        setVisiblePage(0);
      }
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!wallet) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    async function load() {
      try {
        if ((await wallet!.getNetworkId()) !== 0)
          throw new Error("Switch your wallet to Preprod and reconnect.");
        const [used, change, unused, utxos] = await Promise.all([
          wallet!.getUsedAddresses(),
          wallet!.getChangeAddress(),
          wallet!.getUnusedAddresses().catch(() => [] as string[]),
          wallet!.getUtxos().catch(() => []),
        ]);
        const addresses = [
          ...new Set([
            ...used,
            change,
            ...unused,
            ...utxos.map((utxo) => utxo.output.address),
          ]),
        ].filter((address) => address.startsWith("addr_test1"));
        if (!addresses.length)
          throw new Error(
            "This wallet has no Preprod payment addresses to search.",
          );
        const pages: {
          address: string;
          transactions: AddressTransaction[];
          nextPage: number | null;
        }[] = [];
        for (let offset = 0; offset < addresses.length; offset += 5) {
          const batch = await Promise.all(
            addresses.slice(offset, offset + 5).map(async (address) => {
              const response = await fetch(
                `/api/activity?address=${encodeURIComponent(address)}&page=${page}`,
                { signal: controller.signal, cache: "no-store" },
              );
              const result = await response.json();
              if (!response.ok)
                throw new Error(
                  result.error?.message || "Could not load wallet activity.",
                );
              return { address, ...(result as ActivityPage) };
            }),
          );
          pages.push(...batch);
        }
        if (controller.signal.aborted) return;
        setTransactions(mergeWalletActivity([], pages));
        setVisiblePage(0);
        setAddressCount(addresses.length);
        setNextPage(
          pages.some((result) => result.nextPage !== null) ? page + 1 : null,
        );
      } catch (failure) {
        if (!controller.signal.aborted)
          setError(
            failure instanceof Error
              ? failure.message
              : "Could not load wallet activity.",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [wallet, page, revision]);

  function refresh() {
    setTransactions([]);
    setNextPage(null);
    setPage(1);
    setVisiblePage(0);
    setLoading(true);
    setRevision((value) => value + 1);
  }

  const visibleTransactions = transactions.slice(
    visiblePage * rowsPerPage,
    (visiblePage + 1) * rowsPerPage,
  );
  const hasMoreLoaded = (visiblePage + 1) * rowsPerPage < transactions.length;
  function next() {
    if (hasMoreLoaded) setVisiblePage((value) => value + 1);
    else if (nextPage) {
      setLoading(true);
      setTransactions([]);
      setVisiblePage(0);
      setPage(nextPage);
    }
  }

  return (
    <section
      className="market-panel activity-history"
      aria-labelledby="activity-heading"
    >
      <div className="panel-heading">
        <div>
          <h2 id="activity-heading">Transaction history</h2>
          <p>
            Confirmed Kroniq activity across your wallet addresses on Preprod.
          </p>
        </div>
        {wallet && (
          <button className="button" onClick={refresh} disabled={loading}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        )}
      </div>
      <div className="activity-scroll">
        <div className="activity-columns">
          <span>TRANSACTION</span>
          <span>CONFIRMED (LOCAL TIME)</span>
          <span>BLOCK</span>
          <span>WALLET ADDRESS</span>
        </div>
        <div className="activity-body" ref={activityBody}>
          {visibleTransactions.map((transaction) => (
            <div className="activity-row" key={transaction.tx_hash}>
              <div data-label="Transaction">
                <strong title={transaction.tx_hash}>
                  {transaction.tx_hash.slice(0, 16)}…
                </strong>
                <small title={transaction.tx_hash}>{transaction.tx_hash}</small>
              </div>
              <div data-label="Confirmed (local time)">
                <strong>
                  {new Date(transaction.block_time * 1000).toLocaleString()}
                </strong>
                <small>Confirmed on-chain</small>
              </div>
              <div data-label="Block">
                <strong>#{transaction.block_height.toLocaleString()}</strong>
                <small>Transaction {transaction.tx_index + 1} in block</small>
              </div>
              <div data-label="Wallet address">
                <strong title={transaction.addresses.join("\n")}>
                  {transaction.addresses[0]?.slice(0, 16)}…{transaction.addresses[0]?.slice(-4)}
                </strong>
                <small>
                  {transaction.addresses.length > 1
                    ? `${transaction.addresses.length} wallet addresses involved`
                    : "Wallet address involved"}
                </small>
              </div>
            </div>
          ))}
          {!wallet && (
            <div className="empty-state">
              <h3>Connect your wallet</h3>
              <p>
                View confirmed Kroniq transactions across its Preprod addresses.
              </p>
              <button className="button primary" onClick={open}>
                Connect wallet
              </button>
            </div>
          )}
          {wallet && loading && !transactions.length && (
            <div className="empty-state">
              <h3>Loading wallet activity…</h3>
              <p>Reading confirmed transactions from Preprod.</p>
            </div>
          )}
          {wallet && !loading && !transactions.length && !error && (
            <div className="empty-state">
              <h3>No Kroniq transactions on this page</h3>
              <p>
                {nextPage
                  ? "More wallet history is available on the next page."
                  : "Locks, listings, purchases, cancellations, and redemptions appear after confirmation."}
              </p>
            </div>
          )}
          {error && (
            <div className="activity-error" role="alert">
              {error}{" "}
              <button className="button" onClick={refresh} disabled={loading}>
                Try again
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="panel-footer">
        <span>
          {wallet
            ? `${visibleTransactions.length} transactions shown · ${addressCount} wallet addresses`
            : "Connect your wallet to view activity"}
        </span>
        <div className="activity-pagination">
          <button onClick={refresh} disabled={!wallet || (page === 1 && visiblePage === 0) || loading}>
            First page
          </button>
          <button
            onClick={next}
            disabled={(!hasMoreLoaded && !nextPage) || loading || Boolean(error)}
          >
            Next page →
          </button>
        </div>
      </div>
    </section>
  );
}
