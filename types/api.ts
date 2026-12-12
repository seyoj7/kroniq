export type ClaimReference = { txHash: string; outputIndex: number };
export type Claim = ClaimReference & {
  owner: string;
  maturity: number;
  principal: string;
  listingPrice: string | null;
  origin: ClaimReference | null;
  status: "listed" | "unlisted" | "matured";
  staking?: {
    lock: ClaimReference;
    originalPrincipal: string;
    accruedRewards: string;
    registry: ClaimReference;
    positionIndex: number;
  };
};
/** Only references are accepted; values and datums are read from Preprod. */
export type BuildRequest = {
  action:
    | "lock"
    | "stake"
    | "list"
    | "buy"
    | "cancel"
    | "redeem"
    | "collect"
    | "claim-rewards";
  changeAddress: string;
  walletInputs: ClaimReference[];
  claim?: ClaimReference;
  registry?: ClaimReference;
  positionIndex?: number;
  principal?: string;
  maturity?: number;
  amount?: string;
  price?: string;
};
export type RewardPositionSummary = {
  lock: ClaimReference;
  registry: ClaimReference;
  positionIndex: number;
  principal: string;
  maturity: number;
  redeemed: boolean;
  earned: string;
  paid: string;
  claimable: string;
  rewardAddress: string;
};
export type ApiErrorBody = { error: { code: string; message: string } };
