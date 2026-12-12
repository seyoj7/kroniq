import "server-only";
import { BlockfrostProvider } from "@meshsdk/core";
import type { UTxO } from "@meshsdk/core";
import { providerConfig } from "./config.ts";
import { ApiError } from "./errors.ts";

export type ChainOutput = {
  address: string;
  tx_hash: string;
  output_index: number;
  amount: { unit: string; quantity: string }[];
  inline_datum: string | null;
  data_hash: string | null;
  reference_script_hash: string | null;
};

export async function chain<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const { baseUrl, apiKey } = providerConfig();
  const headers = new Headers(options.headers);
  headers.set("project_id", apiKey);
  let response: Response;
  try {
    response = await fetch(baseUrl + path, {
      ...options,
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new ApiError(
      502,
      "PROVIDER_UNAVAILABLE",
      "The Preprod provider could not be reached.",
    );
  }
  if (!response.ok) {
    if (response.status === 404)
      throw new ApiError(
        404,
        "NOT_FOUND",
        "The requested on-chain record was not found.",
      );
    if (response.status === 429 || response.status === 402)
      throw new ApiError(
        503,
        "PROVIDER_LIMIT",
        "The chain provider's request limit has been reached. Try again later.",
      );
    if (response.status === 400 && options.method === "POST")
      throw new ApiError(
        422,
        "TRANSACTION_REJECTED",
        "The node rejected the transaction. Refresh inputs and rebuild it.",
      );
    throw new ApiError(
      502,
      "PROVIDER_ERROR",
      "The Preprod provider could not complete the request.",
    );
  }
  return response.json() as Promise<T>;
}

export async function assertPreprod() {
  const genesis = await chain<{ network_magic: number }>("/genesis");
  if (genesis.network_magic !== 1)
    throw new ApiError(
      503,
      "WRONG_NETWORK",
      "The configured provider is not Cardano Preprod.",
    );
}

export function meshProvider() {
  return new BlockfrostProvider(providerConfig().meshUrl);
}

export async function addressPage(
  address: string,
  page: number,
): Promise<ChainOutput[]> {
  try {
    return await chain<ChainOutput[]>(
      `/addresses/${address}/utxos?count=100&page=${page}&order=asc`,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return [];
    throw error;
  }
}

/** Fully scan a funding address, with an explicit limit instead of silent truncation. */
export async function addressOutputs(address: string): Promise<ChainOutput[]> {
  const outputs: ChainOutput[] = [];
  for (let page = 1; page <= 20; page++) {
    const batch = await addressPage(address, page);
    outputs.push(...batch);
    if (batch.length < 100) return outputs;
  }
  throw new ApiError(
    422,
    "TOO_MANY_UTXOS",
    "This address has too many UTxOs for a single build request.",
  );
}

export function meshUtxo(utxo: ChainOutput): UTxO {
  return {
    input: { txHash: utxo.tx_hash, outputIndex: utxo.output_index },
    output: {
      address: utxo.address,
      amount: utxo.amount,
      ...(utxo.inline_datum ? { plutusData: utxo.inline_datum } : {}),
      ...(utxo.data_hash ? { dataHash: utxo.data_hash } : {}),
    },
  };
}
