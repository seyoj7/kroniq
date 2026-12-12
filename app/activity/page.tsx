import { ActivityHistory } from "./activity-history";
import "./page.css";
export default function Activity() {
  return (
    <div className="activity-page">
      <div className="page-heading">
        <div>
          <h1>Activity</h1>
          <p>
            See confirmed Kroniq transactions involving your connected wallet.
          </p>
        </div>
      </div>
      <ActivityHistory />
    </div>
  );
}
