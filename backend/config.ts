import "server-only";
import { core, resolveScriptHash, serializePlutusScript } from "@meshsdk/core";
import blueprint from "../contract/plutus.json" with { type: "json" };
import { ApiError } from "./errors.ts";

export function contractConfig() {
  const validator = blueprint.validators.find(
    (v) => v.title === "claims.claims.spend",
  );
  if (!validator || blueprint.preamble.plutusVersion !== "v3") {
    throw new ApiError(
      503,
      "INVALID_CONTRACT",
      "Build the Kroniq Plutus V3 contract first.",
    );
  }
  const script = {
    code: core.normalizePlutusScript(validator.compiledCode, "DoubleCBOR"),
    version: "V3" as const,
  };
  const { address } = serializePlutusScript(script, undefined, 0);
  if (resolveScriptHash(script.code, "V3") !== validator.hash) {
    throw new ApiError(
      503,
      "INVALID_CONTRACT",
      "The contract blueprint hash does not match its script.",
    );
  }
  return { script, address, hash: validator.hash };
}

export function providerConfig() {
  const configuredUrl = process.env.BLOCKFROST_BASE_URL?.trim();
  const apiKey = process.env.DEMETER_API_KEY?.trim();
  if (!configuredUrl || !apiKey) {
    throw new ApiError(
      503,
      "NOT_CONFIGURED",
      "Set the Demeter Preprod endpoint and API key on the server.",
    );
  }
  let url: URL;
  try {
    url = new URL(configuredUrl);
  } catch {
    throw new ApiError(503, "INVALID_CONFIG", "The provider URL is invalid.");
  }
  if (
    url.protocol !== "https:" ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  ) {
    throw new ApiError(
      503,
      "INVALID_CONFIG",
      "Use an HTTPS provider base URL without query parameters or user information.",
    );
  }
  const demeterHost = "cardano-preprod.blockfrost-m1.dmtr.host";
  if (url.hostname !== demeterHost) {
    throw new ApiError(
      503,
      "INVALID_CONFIG",
      "Use the Demeter Preprod endpoint without an API key in the hostname.",
    );
  }
  if (!/^[a-zA-Z0-9-]{1,63}$/.test(apiKey))
    throw new ApiError(503, "INVALID_CONFIG", "The Demeter API key format is invalid.");
  const meshUrl = new URL(url);
  meshUrl.hostname = `${apiKey}.${demeterHost}`;
  return {
    baseUrl: url.href.replace(/\/$/, ""),
    apiKey,
    meshUrl: meshUrl.href.replace(/\/$/, ""),
  };
}
