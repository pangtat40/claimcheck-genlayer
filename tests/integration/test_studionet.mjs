// Integration test against live GenLayer Studionet (real consensus,
// real web fetch, real LLM verdicts). Deploys a FRESH ClaimCheck from
// throwaway accounts funded by the simulation faucet and exercises:
//   register false claim -> FALSE flag -> owner revises claim ->
//   reverify SUPPORTED/PARTIAL. Run: npm run test:integration
import { readFileSync } from "node:fs";
import { createAccount, createClient, isSuccessful } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

const RPC = "https://studio.genlayer.com/api";
const GEN = 10n ** 18n;

function actor(name) {
  const account = createAccount();
  return { name, account, client: createClient({ chain: studionet, account }) };
}
const owner = actor("owner");
const checker = actor("checker");
const readClient = createClient({ chain: studionet });

async function fund(a, gen) {
  const res = await fetch(RPC, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sim_fundAccount",
      params: [a.account.address, Number(gen * GEN)] }),
  }).then((r) => r.json());
  if (res.error) throw new Error("faucet failed: " + JSON.stringify(res.error));
}
for (const a of [owner, checker]) await fund(a, 20n);

async function send(a, label, call) {
  const estimate = await a.client.estimateTransactionFeesForWrite(call);
  const hash = await a.client.writeContract({
    ...call, fees: { distribution: estimate.distribution, feeValue: estimate.feeValue },
  });
  const tx = await a.client.waitForFinalization({ hash, interval: 3000, retries: 160 });
  if (!isSuccessful(tx)) throw new Error(`${label} failed: ${tx.statusName}`);
  console.log(`${a.name} ${label} OK ${hash}`);
}
const read = (address, functionName, args = []) =>
  readClient.readContract({ address, functionName, args });

const code = readFileSync(new URL("../../contracts/claimcheck.py", import.meta.url));
const deployEstimate = await owner.client.estimateTransactionFees();
const deployHash = await owner.client.deployContract({
  code, args: [],
  fees: { distribution: deployEstimate.distribution, feeValue: deployEstimate.feeValue },
});
const deployTx = await owner.client.waitForFinalization({ hash: deployHash, interval: 3000, retries: 160 });
if (!isSuccessful(deployTx)) throw new Error("deploy failed");
const address = deployTx.data?.contract_address ?? deployTx.to_address;
console.log("ClaimCheck integration deploy:", address);

const TRUE_CLAIM =
  "This domain is for use in illustrative examples in documents and " +
  "may be used without prior coordination or asking for permission.";

await send(owner, "register_claim", {
  address, functionName: "register_claim",
  args: ["Example Domain",
    "Use of this domain requires prior written permission and a " +
    "50 dollar monthly fee.",
    "https://example.com/", "https://example.org/", 0],
});
await send(checker, "verify_claim (expect FALSE)", {
  address, functionName: "verify_claim", args: [0],
});
let claim = await read(address, "get_claim", [0]);
if (claim.last_verdict !== "FALSE" || claim.status !== "FLAGGED")
  throw new Error(`expected FALSE/FLAGGED, got ${claim.last_verdict}/${claim.status}`);

await send(owner, "revise_claim", {
  address, functionName: "revise_claim", args: [0, TRUE_CLAIM],
});
await send(checker, "verify_claim (expect SUPPORTED/PARTIAL)", {
  address, functionName: "verify_claim", args: [0],
});
claim = await read(address, "get_claim", [0]);
if (!["SUPPORTED", "PARTIAL"].includes(claim.last_verdict))
  throw new Error(`expected SUPPORTED/PARTIAL, got ${claim.last_verdict}`);
console.log(`INTEGRATION PASS ${address} ${claim.last_verdict}`);
