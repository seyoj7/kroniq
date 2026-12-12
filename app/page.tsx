import Link from "next/link";
import "./page.css";

export default function Home() {
  return (
    <div className="overview">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <div className="eyebrow">THE ADA CLAIM MARKET ON CARDANO</div>
          <h1 id="hero-title">
            Sell the stake.
            <br />
            <span>Keep the maturity.</span>
          </h1>
          <p>
            Your ADA has a maturity date. Your plans don’t have to. Sell part or
            all of your claim to someone ready to wait.
          </p>
          <div className="hero-actions">
            <Link className="button primary" href="/marketplace">
              Find a claim
            </Link>
            <Link className="button" href="/create">
              Create a lock
            </Link>
          </div>
          <div className="hero-note">
            Native ADA. Transferable claims. Original maturity.
          </div>
        </div>
        <figure className="claim-diagram">
          <div className="diagram-topline">
            <span>THE ANATOMY OF A CLAIM</span>
            <span className="diagram-label">ILLUSTRATION</span>
          </div>
          <div className="diagram-ticket">
            <div className="ticket-heading">
              <span className="lock-icon" aria-hidden="true">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                >
                  <rect x="5" y="10" width="14" height="11" rx="3" />
                  <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
                </svg>
              </span>
              <div>
                <small>THE UNDERLYING ASSET</small>
                <strong>100 ADA locked</strong>
              </div>
              <span className="ticket-tag">LOCKED</span>
            </div>
            <div className="ticket-detail">
              <span>What changes hands?</span>
              <strong>The right to redeem</strong>
            </div>
          </div>
          <div className="diagram-branches" aria-hidden="true">
            <span />
            <span />
          </div>
          <div className="diagram-owners">
            <div className="diagram-owner">
              <span className="owner-marker">A</span>
              <small>RETAINED CLAIM</small>
              <strong>You keep 60 ADA.</strong>
            </div>
            <div className="diagram-owner">
              <span className="owner-marker">B</span>
              <small>TRANSFERRED CLAIM</small>
              <strong>A buyer takes 40 ADA.</strong>
            </div>
          </div>
          <figcaption>
            <span className="endpoint" aria-hidden="true" />
            <div>
              <strong>Same principal. Same maturity.</strong>
              <span>Ownership can split. The lock stays intact.</span>
            </div>
          </figcaption>
        </figure>
      </section>
      <div className="principles">
        <span>Built on Cardano Preprod</span>
        <span>Full or partial transfers</span>
        <span>Fixed-price listings</span>
        <span>Test ADA staking rewards</span>
      </div>
      <section
        className="staking-preview"
        aria-labelledby="staking-preview-title"
      >
        <div>
          <div className="staking-preview-label">
            <span className="eyebrow">STAKING REWARDS</span>
            <span className="staking-preview-badge">Preprod testnet</span>
          </div>
          <h2 id="staking-preview-title">The claim carries the reward.</h2>
          <p>
            New locks delegate test ADA on Cardano Preprod. At maturity, each
            claim holder is entitled to a share of that lock&apos;s actual
            staking rewards, including rewards earned before they bought the
            claim.
          </p>
        </div>
        <div className="staking-preview-example">
          <span>REWARD SPLIT</span>
          <strong>60% of the claim → 60% of its rewards</strong>
          <strong>40% of the claim → 40% of its rewards</strong>
          <small>
            Final rewards may arrive after maturity because Cardano distributes
            them in later epochs. Older principal-only locks do not earn staking
            rewards.
          </small>
        </div>
      </section>
      <section className="process" aria-labelledby="process-title">
        <div className="process-intro">
          <div className="eyebrow">FROM DEPOSIT TO REDEMPTION</div>
          <h2 id="process-title">
            One lock.
            <br />
            More than one path.
          </h2>
          <p>
            Keep your claim until maturity, or offer it to someone ready to
            wait.
          </p>
          <Link className="text-link" href="/claims">
            Manage your claims
          </Link>
        </div>
        <div className="process-list">
          {[
            [
              "Set your timeline",
              "Deposit test ADA and choose a maturity date. The contract locks your principal and records your ownership on-chain.",
              "LOCK",
            ],
            [
              "Choose your exit",
              "List all or part of your claim at a discount. A buyer pays you and takes ownership, while the ADA stays locked.",
              "TRADE",
            ],
            [
              "Meet at maturity",
              "Each owner redeems their principal at or after the original maturity. Purchases stop at maturity. Trading never resets the clock.",
              "REDEEM",
            ],
          ].map(([title, description, tag]) => (
            <article key={tag}>
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
              <span className="process-tag">{tag}</span>
            </article>
          ))}
        </div>
      </section>
      <section className="start">
        <div>
          <div className="eyebrow">WHAT’S YOUR NEXT MOVE?</div>
          <h2>Take the other side of time.</h2>
          <p>Find a discounted claim, or set a timeline for ADA of your own.</p>
        </div>
        <Link className="button primary" href="/marketplace">
          Explore marketplace
        </Link>
      </section>
      <p className="testnet-note">
        Preprod testnet / Test ADA only. Rewards depend on pool performance and
        are not guaranteed. Network fees are paid separately from locked
        principal.
      </p>
    </div>
  );
}
