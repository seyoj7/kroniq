"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { BrowserWallet } from "@meshsdk/core";
import "./shell.css";

type WalletProvider = {
  name: string;
  enable: () => Promise<{ getNetworkId: () => Promise<number> }>;
};
const WalletContext = createContext<{
  name: string;
  wallet: BrowserWallet | null;
  open: () => void;
}>({ name: "", wallet: null, open: () => {} });
export const useWallet = () => useContext(WalletContext);
const links = [
  ["/", "Overview"],
  ["/marketplace", "Marketplace"],
  ["/claims", "My claims"],
  ["/create", "Create a lock"],
  ["/activity", "Activity"],
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const [wallets, setWallets] = useState<[string, WalletProvider][]>([]);
  const [name, setName] = useState("");
  const [activeWallet, setActiveWallet] = useState<BrowserWallet | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    dialog.current?.close();
  }, [pathname]);
  function open() {
    const cardano = (
      window as Window & { cardano?: Record<string, WalletProvider> }
    ).cardano;
    setWallets(
      Object.entries(cardano ?? {}).filter(
        ([, w]) => w && typeof w.enable === "function",
      ),
    );
    setError("");
    dialog.current?.showModal();
  }
  async function connect(key: string, wallet: WalletProvider) {
    setPending(true);
    setError("");
    try {
      const { BrowserWallet } = await import("@meshsdk/core");
      const api = await BrowserWallet.enable(key);
      if ((await api.getNetworkId()) !== 0)
        throw new Error(
          "Switch your wallet to the Preprod testnet, then try again.",
        );
      setName(wallet.name);
      setActiveWallet(api);
      dialog.current?.close();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Wallet connection was declined or could not be completed. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <WalletContext.Provider value={{ name, wallet: activeWallet, open }}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="navbar">
        <div className="navbar-inner">
          <Link className="brand" href="/" aria-label="Kroniq home">
            <img src="/logo.png" width="35" height="35" alt="" />
            KRONIQ
          </Link>
          <nav className="main-nav" aria-label="Main navigation">
            {links.map(([href, label]) => (
              <Link
                key={href}
                href={href}
                className={pathname === href ? "active" : ""}
                aria-current={pathname === href ? "page" : undefined}
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="header-actions">
            <span className="network-pill">Preprod testnet</span>
            <button className="button primary wallet-button" onClick={open}>
              {name || "Connect wallet"}
            </button>
          </div>
        </div>
      </header>
      <main className="content" id="main">
        {children}
      </main>
      {pathname === "/" && (
        <footer className="footer">
        <span>
          © Kroniq <span className="footer-divider">/</span> A claim on your own
          time.
        </span>
        <span>Cardano Preprod · Test ADA only</span>
        </footer>
      )}
      <dialog
        ref={dialog}
        className="wallet-dialog"
        onClick={(e) => {
          if (e.target === e.currentTarget && !pending) dialog.current?.close();
        }}
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
        aria-labelledby="wallet-title"
      >
        <div className="dialog-heading">
          <h2 id="wallet-title">
            {name ? "Your wallet" : "Connect your wallet"}
          </h2>
          <button
            className="close-button"
            aria-label="Close wallet dialog"
            disabled={pending}
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </div>
        <p>
          Use a Cardano wallet set to Preprod. Connecting does not submit a
          transaction.
        </p>
        {name ? (
          <>
            <div className="wallet-option">{name} connected</div>
            <p className="small">
              Your wallet reports a testnet connection. Select Preprod in the
              wallet before signing a lock transaction.
            </p>
            <button
              className="button"
              onClick={() => {
                setName("");
                setActiveWallet(null);
                dialog.current?.close();
              }}
            >
              Disconnect
            </button>
          </>
        ) : wallets.length ? (
          wallets.map(([key, wallet]) => (
            <button
              className="wallet-option"
              key={key}
              disabled={pending}
              onClick={() => connect(key, wallet)}
            >
              {pending ? "Waiting for wallet…" : wallet.name}
            </button>
          ))
        ) : (
          <div className="wallet-empty">
            <strong>No compatible wallet detected</strong>
            <p>
              Install a CIP-30 compatible Cardano wallet in this browser, select
              Preprod, and reopen this dialog.
            </p>
            <button className="button" onClick={open}>
              Check again
            </button>
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </dialog>
    </WalletContext.Provider>
  );
}
