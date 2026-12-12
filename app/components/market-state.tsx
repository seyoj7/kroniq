"use client";
import Link from "next/link";
import { useState } from "react";
import { useWallet } from "./shell";
import "./market-state.css";

export function MarketState({
  kind,
}: {
  kind: "marketplace" | "claims" | "activity";
}) {
  const { name, open } = useWallet();
  const [tab, setTab] = useState("All");
  const titles = {
    marketplace: "Available claims",
    claims: "Your claims",
    activity: "Transaction history",
  };
  const tabs =
    kind === "claims"
      ? ["All", "Unlisted", "Listed", "Matured"]
      : kind === "activity"
        ? ["All", "Locks", "Purchases", "Redemptions"]
        : [];
  return (
    <section className="market-panel" aria-labelledby="panel-heading">
      <div className="panel-heading">
        <div>
          <h2 id="panel-heading">{titles[kind]}</h2>
          <p>
            {kind === "marketplace"
              ? "Fixed-price ADA claims with an unchanged maturity."
              : "Your on-chain positions, all in one place."}
          </p>
        </div>
        <span className="data-status">Data unavailable</span>
      </div>
      {tabs.length > 0 && (
        <div className="filter-tabs" aria-label="Filter by status">
          {tabs.map((t) => (
            <button
              key={t}
              className={t === tab ? "selected" : ""}
              aria-pressed={t === tab}
              onClick={() => setTab(t)}
            >
              {t}
            </button>
          ))}
        </div>
      )}
      {kind === "marketplace" && (
        <div className="market-columns" aria-hidden="true">
          <span>PRINCIPAL</span>
          <span>ASKING PRICE</span>
          <span>DISCOUNT</span>
          <span>MATURITY</span>
        </div>
      )}
      <div className="empty-state">
        {kind === "activity" && (
          <div className="empty-icon" aria-hidden="true">
            ≡
          </div>
        )}
        <h3>
          {kind !== "marketplace" && !name
            ? "Your wallet is the starting point."
            : "Live claim data is not connected yet."}
        </h3>
        <p>
          {kind !== "marketplace" && !name
            ? "Connect a wallet to get ready. Your claims and transactions will appear here once live chain data is available."
            : "The marketplace will show verified claims from Cardano Preprod once the contract and chain service are connected."}
        </p>
        {kind !== "marketplace" && !name ? (
          <button className="button primary" onClick={open}>
            Connect wallet
          </button>
        ) : (
          <Link className="button" href="/create">
            Explore lock creation
          </Link>
        )}
      </div>
      <div className="panel-footer">
        <span>
          {tab === "All"
            ? "On-chain state is the source of truth."
            : `${tab} filter selected. Live data is not available yet.`}
        </span>
        <span>Preprod only</span>
      </div>
    </section>
  );
}
