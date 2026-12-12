import "server-only";
import { deserializeAddress } from "@meshsdk/core";
import { contractConfig } from "./config.ts";
import { chain } from "./provider.ts";
import { stakingBase } from "./staking.ts";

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

export function touchesKroniq(
  utxos: TransactionUtxos,
  scriptAddress: string,
  stakingHashes: string[] = [],
): boolean {
  return [...utxos.inputs, ...utxos.outputs].some(({ address }) => {
    if (address === scriptAddress) return true;
    try {
      return stakingHashes.includes(deserializeAddress(address).scriptHash);
    } catch {
      return false;
    }
  });
}

export async function kroniqActivity(
  transactions: ActivityTransaction[],
): Promise<ActivityTransaction[]> {
  const scriptAddress = contractConfig().address;
  const base = stakingBase();
  const stakingHashes = [base.claimHash, base.registryHash];
  const matching: ActivityTransaction[] = [];
  for (let offset = 0; offset < transactions.length; offset += 5) {
    const batch = await Promise.all(
      transactions.slice(offset, offset + 5).map(async (transaction) => {
        const utxos = await chain<TransactionUtxos>(
          `/txs/${transaction.tx_hash}/utxos`,
        );
        return touchesKroniq(utxos, scriptAddress, stakingHashes)
          ? transaction
          : null;
      }),
    );
    matching.push(
      ...batch.filter(
        (transaction): transaction is ActivityTransaction =>
          transaction !== null,
      ),
    );
  }
  return matching;
}
