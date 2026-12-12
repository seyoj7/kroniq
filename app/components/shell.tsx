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
  ["/stake", "Stake"],
  ["/activity", "Activity"],
];

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const [wallets, setWallets] = useState<[string, WalletProvider][]>([]);
  const [name, setName] = useState("");
  const [connectedAddress, setConnectedAddress] = useState("");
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
      setConnectedAddress(await api.getChangeAddress());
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
          <span className="footer-brand">
            © Kroniq <span className="footer-divider">/</span>
            <a
              className="footer-github"
              href="https://github.com/seyoj7/cardano-init"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="View Kroniq on GitHub (opens in a new tab)"
              title="View Kroniq on GitHub"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 .297C5.37.297 0 5.67 0 12.297c0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.043-1.61-4.043-1.61-.546-1.387-1.333-1.756-1.333-1.756-1.09-.745.083-.729.083-.729 1.205.084 1.838 1.237 1.838 1.237 1.07 1.835 2.809 1.305 3.495.998.108-.776.418-1.305.762-1.605-2.665-.3-5.467-1.334-5.467-5.931 0-1.31.469-2.381 1.236-3.221-.124-.303-.536-1.524.117-3.176 0 0 1.008-.322 3.301 1.23A11.52 11.52 0 0 1 12 6.098c1.02.005 2.045.138 3.003.404 2.291-1.552 3.297-1.23 3.297-1.23.655 1.652.243 2.873.12 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.628-5.479 5.925.43.372.823 1.102.823 2.222 0 1.606-.015 2.898-.015 3.293 0 .322.216.694.825.576C20.565 22.092 24 17.595 24 12.297c0-6.627-5.373-12-12-12" />
              </svg>
            </a>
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
            <div className="wallet-option wallet-connected">
              <strong>{name} connected</strong>
              <span title={connectedAddress}>
                {connectedAddress.length > 20
                  ? `${connectedAddress.slice(0, 15)}…${connectedAddress.slice(-5)}`
                  : connectedAddress}
              </span>
            </div>
            <p className="small">
              Your wallet reports a testnet connection. Select Preprod in the
              wallet before signing a lock transaction.
            </p>
            <button
              className="button"
              onClick={() => {
                setName("");
                setConnectedAddress("");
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
