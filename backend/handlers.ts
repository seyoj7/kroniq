import "server-only";
import { resolveTxHash } from "@meshsdk/core";
import { kroniqActivity } from "./activity.ts";
import { contractConfig } from "./config.ts";
import { claimsPage } from "./claims.ts";
import { keyHash, parseBuild, walletAddress } from "./data.ts";
import { ApiError, errorResponse, requireValue } from "./errors.ts";
import { assertPreprod, chain } from "./provider.ts";
import { buildReceipt, verifyReceipt } from "./receipts.ts";
import { buildTransaction } from "./transactions.ts";
import { rewardsPage } from "./rewards.ts";

function json(data: unknown) {
  return Response.json(data, { headers: { "Cache-Control": "no-store" } });
}

export async function readBody(
  request: Request,
): Promise<Record<string, unknown>> {
  requireValue(
    request.headers.get("content-type")?.split(";")[0].trim() ===
      "application/json",
    "Use application/json.",
  );
  const reader = request.body?.getReader();
  requireValue(reader, "A JSON request body is required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 131072) {
      await reader.cancel();
      throw new ApiError(413, "BODY_TOO_LARGE", "Request exceeds 128 KiB.");
    }
    chunks.push(value);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    requireValue(
      body !== null && typeof body === "object" && !Array.isArray(body),
      "Expected a JSON object.",
    );
    return body as Record<string, unknown>;
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Provide a valid JSON object.");
  }
}

function pageNumber(url: URL) {
  const raw = url.searchParams.get("page") ?? "1";
  requireValue(
    /^[1-9][0-9]{0,5}$/.test(raw),
    "Page must be a positive integer.",
  );
  return Number(raw);
}

export async function handle(request: Request, segments: string[] = []) {
  try {
    const path = segments.join("/");
    const url = new URL(request.url);
    if (request.method === "GET" && (path === "" || path === "config")) {
      const contract = contractConfig();
      return json({
        network: "preprod",
        networkMagic: 1,
        scriptAddress: contract.address,
        scriptHash: contract.hash,
        providerConfigured: Boolean(
          process.env.BLOCKFROST_BASE_URL && process.env.DEMETER_API_KEY,
        ),
      });
    }
    const get =
      [
        "health",
        "claims",
        "marketplace",
        "activity",
        "rewards",
        "transactions/status",
      ].includes(path) && request.method === "GET";
    const post =
      ["transactions/build", "transactions/submit"].includes(path) &&
      request.method === "POST";
    if (!get && !post)
      throw new ApiError(404, "NOT_FOUND", "API route not found.");
    if (post) {
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin)
        throw new ApiError(
          403,
          "INVALID_ORIGIN",
          "Use the same origin as the application.",
        );
    }
    // Validate user inputs before making paid provider calls.
    const page = get ? pageNumber(url) : 1;
    const owner = url.searchParams.has("owner")
      ? keyHash(url.searchParams.get("owner"))
      : undefined;
    const address =
      path === "activity"
        ? walletAddress(url.searchParams.get("address")).address
        : undefined;
    const body = post ? await readBody(request) : undefined;
    const build = path === "transactions/build" ? parseBuild(body) : undefined;
    const hash =
      path === "transactions/status" ? url.searchParams.get("hash") : undefined;
    if (hash !== undefined)
      requireValue(
        typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash),
        "Supply a transaction hash.",
      );
    let signedTx: string | undefined;
    if (path === "transactions/submit") {
      requireValue(
        typeof body?.signedTx === "string" &&
          /^(?:[a-f0-9]{2})+$/i.test(body.signedTx) &&
          body.signedTx.length <= 65536,
        "Supply the signed transaction as CBOR hex.",
      );
      signedTx = body.signedTx;
      let txHash: string;
      try {
        txHash = resolveTxHash(signedTx);
      } catch {
        throw new ApiError(
          400,
          "INVALID_TRANSACTION",
          "The signed transaction CBOR is invalid.",
        );
      }
      verifyReceipt(body.receipt, txHash);
    }
    await assertPreprod();
    if (path === "health") {
      const tip = await chain<{ hash: string; slot: number; time: number }>(
        "/blocks/latest",
      );
      return json({
        network: "preprod",
        healthy: true,
        tip: { hash: tip.hash, slot: tip.slot, time: tip.time },
      });
    }
    if (path === "claims" || path === "marketplace")
      return json(await claimsPage(page, owner, path === "marketplace"));
    if (path === "rewards") {
      requireValue(owner, "Supply an owner payment key hash.");
      return json(await rewardsPage(owner));
    }
    if (path === "activity") {
      let transactions: {
        tx_hash: string;
        tx_index: number;
        block_height: number;
        block_time: number;
      }[];
      try {
        transactions = await chain(
          `/addresses/${address}/transactions?count=20&page=${page}&order=desc`,
        );
      } catch (error) {
        if (error instanceof ApiError && error.status === 404)
          transactions = [];
        else throw error;
      }
      return json({
        transactions: await kroniqActivity(transactions),
        page,
        nextPage: transactions.length === 20 ? page + 1 : null,
      });
    }
    if (path === "transactions/status") {
      try {
        const tx = await chain<{
          hash: string;
          block: string;
          block_height: number;
          block_time: number;
          fees: string;
        }>(`/txs/${hash}`);
        return json({
          status: "confirmed",
          txHash: tx.hash,
          block: tx.block,
          blockHeight: tx.block_height,
          blockTime: tx.block_time,
          fee: tx.fees,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404)
          return json({ status: "unknown", txHash: hash });
        throw error;
      }
    }
    if (build) {
      const result = await buildTransaction(build);
      return json({
        ...result,
        receipt: buildReceipt(result.txHash, result.expiresAt),
      });
    }
    const submittedHash = await chain<string>("/tx/submit", {
      method: "POST",
      headers: { "Content-Type": "application/cbor" },
      body: Buffer.from(signedTx!, "hex"),
    });
    return json({ status: "submitted", txHash: submittedHash });
  } catch (error) {
    return errorResponse(error);
  }
}
