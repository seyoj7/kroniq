import Link from "next/link";
import { MarketListings } from "./market-listings";
import "./page.css";
export default function Marketplace() {
  return (
    <div className="marketplace-page">
      <div className="page-heading">
        <div>
          <h1>Marketplace</h1>
          <p>
            Buy a claim at a discount. Redeem its full principal at maturity.
          </p>
        </div>
        <Link href="/create" className="button">
          Stake <span aria-hidden="true">→</span>
        </Link>
      </div>
      <MarketListings />
    </div>
  );
}
