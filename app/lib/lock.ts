import type { BrowserWallet } from "@meshsdk/core";
import type {
  ApiErrorBody,
  BuildRequest,
  ClaimReference,
} from "../../types/api";

export function adaToLovelace(value: string): string {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(value))
    throw new Error(
      "Enter a positive ADA amount with no more than six decimal places.",
    );
  const [whole, fraction = ""] = value.split(".");
  const amount = BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, "0"));
  if (amount <= 0n || amount > 45000000000000000n)
    throw new Error("Enter a positive ADA amount within the ADA supply.");
  return amount.toString();
}

export async function walletFunding(
  wallet: Pick<BrowserWallet, "getNetworkId" | "getChangeAddress" | "getUtxos">,
  owner?: string,
): Promise<{
  changeAddress: string;
  walletInputs: ClaimReference[];
}> {
  if ((await wallet.getNetworkId()) !== 0)
    throw new Error("Switch your wallet to Preprod and reconnect.");
  const preferredAddress = await wallet.getChangeAddress();
  const utxos = await wallet.getUtxos();
  const { deserializeAddress } = await import("@meshsdk/core");
  const eligible = utxos.filter(
    (utxo) =>
      utxo.output.address.startsWith("addr_test1") &&
      (!owner ||
        deserializeAddress(utxo.output.address).pubKeyHash === owner) &&
      !utxo.output.plutusData &&
      !utxo.output.dataHash &&
      !utxo.output.scriptRef,
  );
  const byAddress = new Map<string, typeof eligible>();
  for (const utxo of eligible) {
    const group = byAddress.get(utxo.output.address) ?? [];
    group.push(utxo);
    byAddress.set(utxo.output.address, group);
  }
  const total = (group: typeof eligible) =>
    group.reduce(
      (sum, utxo) =>
        sum +
        BigInt(
          utxo.output.amount.find((asset) => asset.unit === "lovelace")
            ?.quantity ?? "0",
        ),
      0n,
    );
  const changeAddress = [...byAddress.entries()].sort((a, b) => {
    const left = total(a[1]);
    const right = total(b[1]);
    if (left === right)
      return a[0] === preferredAddress ? -1 : b[0] === preferredAddress ? 1 : 0;
    return left > right ? -1 : 1;
  })[0]?.[0];
  if (!changeAddress)
    throw new Error(
      owner
        ? "This claim's owner address needs spendable ADA for fees and a separate collateral input. Fund that address and try again."
        : "No spendable Preprod ADA inputs were found in this wallet.",
    );
  const sameAddress = (byAddress.get(changeAddress) ?? [])
    .sort((a, b) => {
      const left = BigInt(
        a.output.amount.find((asset) => asset.unit === "lovelace")?.quantity ??
          "0",
      );
      const right = BigInt(
        b.output.amount.find((asset) => asset.unit === "lovelace")?.quantity ??
          "0",
      );
      return left === right ? 0 : left > right ? -1 : 1;
    })
    .slice(0, 30);
  if (!sameAddress.length)
    throw new Error(
      "No spendable Preprod ADA inputs were found in this wallet.",
    );
  return {
    changeAddress,
    walletInputs: sameAddress.map(({ input }) => ({
      txHash: input.txHash,
      outputIndex: input.outputIndex,
    })),
  };
}

export async function postTransaction<T>(
  path: string,
  body: Record<string, unknown> | BuildRequest,
): Promise<T> {
  const response = await fetch(`/api/transactions/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data: T | ApiErrorBody = await response.json();
  if (!response.ok) {
    const message =
      "error" in (data as ApiErrorBody)
        ? (data as ApiErrorBody).error.message
        : "The transaction request failed.";
    throw new Error(message);
  }
  return data as T;
}
