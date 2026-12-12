import "server-only";
import { contractConfig } from "./config.ts";
import { chain } from "./provider.ts";

export type ActivityTransaction = {
  tx_hash: string;
  tx_index: number;
  block_height: number;
  block_time: number;
};

type TransactionUtxos = {
  inputs: { address: string }[];
  outputs: { address: string }[];
};

export function touchesKroniq(utxos: TransactionUtxos, scriptAddress: string): boolean {
  return utxos.inputs.some(input => input.address === scriptAddress) ||
    utxos.outputs.some(output => output.address === scriptAddress);
}

export async function kroniqActivity(transactions: ActivityTransaction[]): Promise<ActivityTransaction[]> {
  const scriptAddress = contractConfig().address;
  const matching: ActivityTransaction[] = [];
  for (let offset = 0; offset < transactions.length; offset += 5) {
    const batch = await Promise.all(transactions.slice(offset, offset + 5).map(async transaction => {
      const utxos = await chain<TransactionUtxos>(`/txs/${transaction.tx_hash}/utxos`);
      return touchesKroniq(utxos, scriptAddress) ? transaction : null;
    }));
    matching.push(...batch.filter((transaction): transaction is ActivityTransaction => transaction !== null));
  }
  return matching;
}
