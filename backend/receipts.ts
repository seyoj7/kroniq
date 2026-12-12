import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ApiError, requireValue } from "./errors.ts";

const sessionSecret = randomBytes(32);
function secret() {
  const value = process.env.TX_BUILD_SECRET;
  if (!value && process.env.NODE_ENV === "production")
    throw new ApiError(503, "INVALID_CONFIG", "Set TX_BUILD_SECRET before building or submitting production transactions.");
  if (value && value.length < 32)
    throw new ApiError(
      503,
      "INVALID_CONFIG",
      "TX_BUILD_SECRET must have at least 32 characters.",
    );
  return value || sessionSecret;
}
export function buildReceipt(txHash: string, expiresAt: number) {
  const payload = Buffer.from(JSON.stringify({ txHash, expiresAt })).toString(
    "base64url",
  );
  return (
    payload +
    "." +
    createHmac("sha256", secret()).update(payload).digest("base64url")
  );
}
export function verifyReceipt(
  token: unknown,
  txHash: string,
  now = Date.now(),
) {
  requireValue(
    typeof token === "string" && token.length <= 1024,
    "Supply the build receipt returned with the unsigned transaction.",
  );
  const [payload, signature, extra] = token.split(".");
  requireValue(payload && signature && !extra, "Invalid build receipt.");
  const expected = createHmac("sha256", secret()).update(payload).digest();
  const actual = Buffer.from(signature, "base64url");
  requireValue(
    actual.length === expected.length && timingSafeEqual(actual, expected),
    "Invalid build receipt.",
  );
  let record: { txHash: string; expiresAt: number };
  try {
    record = JSON.parse(Buffer.from(payload, "base64url").toString());
  } catch {
    throw new ApiError(400, "INVALID_REQUEST", "Invalid build receipt.");
  }
  requireValue(
    record.txHash === txHash,
    "The signed transaction body differs from the built transaction.",
  );
  if (record.expiresAt <= now)
    throw new ApiError(
      409,
      "BUILD_EXPIRED",
      "This build has expired. Refresh inputs and build again.",
    );
}
