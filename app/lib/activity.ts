export type AddressTransaction = {
  tx_hash: string;
  tx_index: number;
  block_height: number;
  block_time: number;
};

export type WalletTransaction = AddressTransaction & { addresses: string[] };

export function mergeWalletActivity(
  previous: WalletTransaction[],
  pages: { address: string; transactions: AddressTransaction[] }[],
): WalletTransaction[] {
  const byHash = new Map(
    previous.map((transaction) => [
      transaction.tx_hash,
      { ...transaction, addresses: [...transaction.addresses] },
    ]),
  );
  for (const page of pages) {
    for (const transaction of page.transactions) {
      const existing = byHash.get(transaction.tx_hash);
      if (existing) {
        if (!existing.addresses.includes(page.address))
          existing.addresses.push(page.address);
      } else
        byHash.set(transaction.tx_hash, {
          ...transaction,
          addresses: [page.address],
        });
    }
  }
  return [...byHash.values()].sort(
    (a, b) =>
      b.block_height - a.block_height ||
      b.tx_index - a.tx_index ||
      a.tx_hash.localeCompare(b.tx_hash),
  );
}
