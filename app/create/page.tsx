"use client";
import { useEffect, useRef, useState } from "react";
import { useWallet } from "../components/shell";
import { adaToLovelace, postTransaction, walletFunding } from "../lib/lock";
import "./page.css";

export default function Create() {
  const { name, wallet, open } = useWallet();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [duration, setDuration] = useState(0);
  const [review, setReview] = useState(false);
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [submissionError, setSubmissionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [txHash, setTxHash] = useState("");
  const [txStatus, setTxStatus] = useState<"submitted" | "confirmed" | "">("");
  useEffect(() => {
    if (review && !reviewDialog.current?.open) reviewDialog.current?.showModal();
    if (!review && reviewDialog.current?.open) reviewDialog.current.close();
  }, [review]);
  useEffect(() => {
    if (!txHash || txStatus !== "submitted") return;
    let active = true;
    const check = async () => {
      try {
        const response = await fetch(
          `/api/transactions/status?hash=${txHash}`,
          { cache: "no-store" },
        );
        if (!response.ok) return;
        const result: { status: string } = await response.json();
        if (active && result.status === "confirmed") setTxStatus("confirmed");
      } catch {
        /* Keep submitted state; the next check may succeed. */
      }
    };
    void check();
    const timer = window.setInterval(check, 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [txHash, txStatus]);
  function chooseDays(days: number) {
    const d = new Date(Date.now() + days * 86400000);
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
    setDate(local);
    setDuration(days);
    setReview(false);
    setSubmissionError("");
  }
  function preview(e: React.FormEvent) {
    e.preventDefault();
    if (txHash) {
      setReview(true);
      return;
    }
    setReview(false);
    setSubmissionError("");
    try {
      adaToLovelace(amount);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Enter a valid ADA amount.",
      );
      return;
    }
    if (!date || new Date(date).getTime() <= Date.now() + 60000) {
      setError("Choose a maturity at least one minute in the future.");
      return;
    }
    setError("");
    setReview(true);
  }
  async function submitLock() {
    if (!wallet) {
      open();
      return;
    }
    setBusy(true);
    setSubmissionError("");
    try {
      const maturity = new Date(date).getTime();
      if (maturity <= Date.now() + 60000)
        throw new Error("Choose a maturity at least one minute in the future.");
      const funding = await walletFunding(wallet);
      const built = await postTransaction<{
        unsignedTx: string;
        txHash: string;
        receipt: string;
      }>("build", {
        action: "stake",
        ...funding,
        principal: adaToLovelace(amount),
        maturity,
      });
      const witnessSet = await wallet.signTx(built.unsignedTx, true, false);
      const { addWitnesses, resolveTxHash } = await import("@meshsdk/core");
      const signedTx = await addWitnesses(built.unsignedTx, witnessSet);
      if (resolveTxHash(signedTx) !== built.txHash)
        throw new Error(
          "The wallet changed the transaction body. Rebuild and try again.",
        );
      const submitted = await postTransaction<{
        txHash: string;
        status: string;
      }>("submit", {
        signedTx,
        receipt: built.receipt,
      });
      if (submitted.txHash !== built.txHash)
        throw new Error(
          "The provider returned a different transaction hash. Check your wallet activity.",
        );
      setTxHash(submitted.txHash);
      setTxStatus("submitted");
    } catch (failure) {
      setSubmissionError(
        failure instanceof Error
          ? failure.message
          : "The stake could not be submitted.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="create-page">
      <div className="create-heading">
        <h1>Stake ADA</h1>
        <p>
          Lock ADA until a date you choose. Keep the claim, or trade it before
          maturity.
        </p>
      </div>
      <div className="create-grid">
        <form className="lock-form" onSubmit={preview}>
          <div className="form-title">
            <h2>Your stake</h2>
            <span className="small">Preprod testnet</span>
          </div>
          <label htmlFor="principal">Amount to stake</label>
          <div className="amount-field">
            <input
              id="principal"
              disabled={busy || Boolean(txHash)}
              inputMode="decimal"
              placeholder="0.00"
              required
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setReview(false);
              }}
            />
            <span>ADA</span>
          </div>
          <p className="field-note">
            Your principal must cover the network’s minimum ADA requirement.
            Fees and a separate stake-registration deposit are paid separately.
            Kroniq does not currently reclaim that deposit.
          </p>
          <label htmlFor="maturity">Maturity date</label>
          <input
            id="maturity"
            disabled={busy || Boolean(txHash)}
            type="datetime-local"
            required
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              setDuration(0);
              setReview(false);
            }}
          />
          <div className="duration-options">
            {[30, 90, 180, 365].map((days) => (
              <button
                key={days}
                type="button"
                disabled={busy || Boolean(txHash)}
                className={duration === days ? "selected" : ""}
                aria-pressed={duration === days}
                onClick={() => chooseDays(days)}
              >
                {days} days
              </button>
            ))}
          </div>
          <p className="field-note">
            Shown in your local timezone. Principal stays locked until this
            date.
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button
            className="button primary full-width"
            type="submit"
            disabled={busy}
          >
            {txHash ? "View stake status" : "Preview stake"}
          </button>
          <p className="field-note centered">
            Your wallet will ask you to approve the stake before submission.
          </p>
        </form>
        <aside className="lock-summary">
          <div className="eyebrow">KNOW YOUR POSITION</div>
          <h2>
            A fixed date.
            <br />
            An open choice.
          </h2>
          <p>
            Hold to maturity or offer your claim to a buyer. The ADA stays in
            the contract until it can be redeemed.
          </p>
          <dl>
            <div>
              <dt>Asset</dt>
              <dd>Test ADA</dd>
            </div>
            <div>
              <dt>Ownership</dt>
              <dd>Your wallet</dd>
            </div>
            <div>
              <dt>Staking rewards</dt>
              <dd>Actual epoch rewards, when earned</dd>
            </div>
            <div>
              <dt>Tradable claim tokens</dt>
              <dd>None</dd>
            </div>
          </dl>
          <p className="summary-note">
            Every resulting claim must satisfy the network minimum, including
            both sides of a partial split.
          </p>
        </aside>
      </div>
      <dialog
        ref={reviewDialog}
        className="lock-review"
        aria-labelledby="stake-preview-title"
        onClose={() => setReview(false)}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        {review && (
          <>
          <div className="review-heading">
            <div className="eyebrow" id="stake-preview-title">STAKE PREVIEW</div>
            <button
              type="button"
              className="close-button"
              aria-label="Close stake preview"
              disabled={busy}
              onClick={() => reviewDialog.current?.close()}
            >
              ×
            </button>
          </div>
          <h2>
            {Number(amount).toLocaleString(undefined, {
              maximumFractionDigits: 6,
            })}{" "}
            ADA
          </h2>
          <p>
            Matures{" "}
            {new Date(date).toLocaleString(undefined, {
              dateStyle: "long",
              timeStyle: "short",
            })}
          </p>
          {txHash ? (
            <div className="form-notice" role="status">
              {txStatus === "confirmed"
                ? "Stake confirmed on Preprod."
                : "Stake submitted. Waiting for confirmation…"}
              <br />
              Transaction: <code className="tx-hash">{txHash}</code>
            </div>
          ) : (
            <>
              <div className="form-notice">
                The server checks the live network minimum and fees. Your wallet
                shows the transaction before you approve it. This transaction
                registers and delegates a script stake address. Rewards depend
                on pool performance and may arrive after maturity.
              </div>
              <button
                className="button primary"
                type="button"
                disabled={busy}
                onClick={submitLock}
              >
                {busy
                  ? "Preparing transaction…"
                  : name
                    ? "Stake ADA"
                    : "Connect wallet to stake"}
              </button>
            </>
          )}
          {submissionError && (
            <p role="alert" className="error">
              {submissionError}
            </p>
          )}
          </>
        )}
      </dialog>
      <div className="form-notice">
        You retain ownership of the claim. There is no early withdrawal, and
        trading does not change maturity. Actual Preprod staking rewards follow
        the claim and are paid after they reach the registry. Cardano rewards
        are paid by epoch, roughly every five days, with an initial delay of
        about 15–20 days.
      </div>
    </div>
  );
}
