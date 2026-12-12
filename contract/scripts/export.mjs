import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const project = fileURLToPath(new URL("../", import.meta.url));
const aiken = process.platform === "win32" ? "aiken.exe" : "aiken";
function run(args) {
  const result = spawnSync(aiken, args, { cwd: project, encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `${aiken} ${args.join(" ")} failed:\n${result.stderr}\n${result.stdout}`,
    );
  }
  return result.stdout.trim();
}

run(["fmt", "--check"]);
const tests = JSON.parse(run(["check", "-D"]));
if (tests.summary.failed || tests.summary.total === 0)
  throw new Error("Contract tests did not pass.");
run(["build", "--trace-level", "silent"]);
const blueprint = JSON.parse(
  readFileSync(new URL("../plutus.json", import.meta.url), "utf8"),
);
const validator = blueprint.validators.find(
  (v) => v.title === "claims.claims.spend",
);
if (!validator || blueprint.preamble.plutusVersion !== "v3")
  throw new Error("Expected the Kroniq Plutus V3 validator.");
const address = run([
  "blueprint",
  "address",
  "--module",
  "claims",
  "--validator",
  "claims",
]);
const script = JSON.parse(
  run(["blueprint", "convert", "--module", "claims", "--validator", "claims"]),
);
if (!address.startsWith("addr_test1") || script.type !== "PlutusScriptV3")
  throw new Error("Unexpected export format.");
const directory = new URL("../artifacts/", import.meta.url);
mkdirSync(directory, { recursive: true });
writeFileSync(
  new URL("claims.plutus", directory),
  JSON.stringify(script, null, 2) + "\n",
);
writeFileSync(new URL("claims.addr", directory), address + "\n");
writeFileSync(
  new URL("manifest.json", directory),
  JSON.stringify(
    {
      network: "preprod",
      networkMagic: 1,
      validator: validator.title,
      scriptHash: validator.hash,
      address,
      compiler: blueprint.preamble.compiler.version,
      testsPassed: tests.summary.passed,
      deployed: false,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  `${tests.summary.passed} tests passed. Exported Plutus V3 artifacts.\nScript hash: ${validator.hash}\nTestnet address: ${address}\nNothing has been submitted on-chain.`,
);
