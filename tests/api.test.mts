import { test } from "node:test";
import assert from "node:assert/strict";
import { providerConfig } from "../backend/config.ts";
import { chain } from "../backend/provider.ts";
import { handle } from "../backend/handlers.ts";
import { ref } from "./fixtures.mts";

test("API config works offline and malformed requests fail before provider access", async () => {
  const config = await handle(new Request("http://localhost/api"));
  assert.equal(config.status, 200);
  assert.equal((await config.json()).network, "preprod");
  assert.equal(
    (
      await handle(
        new Request("http://localhost/api/transactions/status?hash=bad"),
        ["transactions", "status"],
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await handle(
        new Request("http://localhost/api/transactions/build", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            origin: "https://other.example",
          },
          body: "{}",
        }),
        ["transactions", "build"],
      )
    ).status,
    403,
  );
});

test("API rejects wrong networks, hides provider errors and distinguishes missing transactions", async () => {
  const originalFetch = globalThis.fetch;
  const previousUrl = process.env.BLOCKFROST_BASE_URL;
  const previousKey = process.env.DEMETER_API_KEY;
  process.env.BLOCKFROST_BASE_URL =
    "https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0";
  process.env.DEMETER_API_KEY = "blockfrostexample123";
  try {
    globalThis.fetch = async () => Response.json({ network_magic: 2 });
    assert.equal(
      (await handle(new Request("http://localhost/api/health"), ["health"]))
        .status,
      503,
    );
    globalThis.fetch = async () => {
      throw new Error("private-provider-token");
    };
    const failed = await handle(new Request("http://localhost/api/health"), [
      "health",
    ]);
    assert.equal(failed.status, 502);
    assert.ok(!(await failed.text()).includes("private-provider-token"));
    globalThis.fetch = async (url) =>
      String(url).endsWith("/genesis")
        ? Response.json({ network_magic: 1 })
        : new Response(null, { status: 404 });
    const missing = await handle(
      new Request(
        `http://localhost/api/transactions/status?hash=${ref.txHash}`,
      ),
      ["transactions", "status"],
    );
    assert.equal(missing.status, 200);
    assert.equal((await missing.json()).status, "unknown");
  } finally {
    globalThis.fetch = originalFetch;
    if (previousUrl === undefined) delete process.env.BLOCKFROST_BASE_URL;
    else process.env.BLOCKFROST_BASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.DEMETER_API_KEY;
    else process.env.DEMETER_API_KEY = previousKey;
  }
});

test("separate Demeter key authenticates REST and Mesh without public key exposure", async () => {
  const previousUrl = process.env.BLOCKFROST_BASE_URL;
  const previousKey = process.env.DEMETER_API_KEY;
  const originalFetch = globalThis.fetch;
  const key = "blockfrostexample123";
  process.env.BLOCKFROST_BASE_URL =
    "https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0";
  process.env.DEMETER_API_KEY = key;
  try {
    const config = providerConfig();
    assert.equal(config.baseUrl, process.env.BLOCKFROST_BASE_URL);
    assert.equal(
      config.meshUrl,
      `https://${key}.cardano-preprod.blockfrost-m1.dmtr.host/api/v0`,
    );
    globalThis.fetch = async (url, options) => {
      assert.equal(String(url), `${config.baseUrl}/genesis`);
      assert.equal(new Headers(options?.headers).get("project_id"), key);
      return Response.json({ network_magic: 1 });
    };
    assert.equal(
      (await chain<{ network_magic: number }>("/genesis")).network_magic,
      1,
    );
    const response = await handle(new Request("http://localhost/api/config"));
    assert.ok(!(await response.text()).includes(key));
    delete process.env.DEMETER_API_KEY;
    assert.throws(() => providerConfig(), /endpoint and API key/);
  } finally {
    globalThis.fetch = originalFetch;
    if (previousUrl === undefined) delete process.env.BLOCKFROST_BASE_URL;
    else process.env.BLOCKFROST_BASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.DEMETER_API_KEY;
    else process.env.DEMETER_API_KEY = previousKey;
  }
});
