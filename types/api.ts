export type ClaimReference = { txHash: string; outputIndex: number };
export type Claim = ClaimReference & {
  owner: string;
  maturity: number;
  principal: string;
  listingPrice: string | null;
  origin: ClaimReference | null;
  status: "listed" | "unlisted" | "matured";
};
export type BuildRequest = {
  action: "lock" | "list" | "buy" | "cancel" | "redeem";
  changeAddress: string;
  /** Only references are accepted; values and datums are read from Preprod. */
  walletInputs: ClaimReference[];
  claim?: ClaimReference;
  principal?: string;
  maturity?: number;
  amount?: string;
  price?: string;
};
export type ApiErrorBody = { error: { code: string; message: string } };
