// Deploy + full live demo for ClaimCheck on Studionet.
//   claim 0: claim matches the evidence page       -> SUPPORTED
//   claim 1: claim contradicts the evidence        -> FALSE -> FLAGGED
//            non-owner revise / owner pause revert; owner revises the
//            claim publicly -> reverify SUPPORTED/PARTIAL
//   claim 2: core true, production-service add-on  -> PARTIAL (or FALSE)
//   claim 3: unfetchable evidence URL              -> UNREACHABLE
//   claim 4: 1h cooldown, second verify must revert; pause/resume;
//            retire is terminal
// Owner is the agent wallet (~/.genlayer/agent-wallet.json, key never
// printed); verifications are triggered by a second account: anyone
// may verify a claim. Evidence pages are the stable example.com/.org
// reserved-domain pages; claims are written against their known text.
// Run: npm run demo
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { createAccount, createClient, isSuccessful } from "genlayer-js";
import { studionet } from "genlayer-js/chains";

const RPC = "https://studio.genlayer.com/api";
const GEN = 10n ** 18n;

const wallet = JSON.parse(
  readFileSync(`${homedir()}/.genlayer/agent-wallet.json`, "utf8"));
const ownerAccount = createAccount(wallet.data[0].private_key);
const owner = { name: "owner", account: ownerAccount,
  client: createClient({ chain: studionet, account: ownerAccount }) };
const checkerAccount = createAccount();
const checker = { name: "checker", account: checkerAccount,
  client: createClient({ chain: studionet, account: checkerAccount }) };
const readClient = createClient({ chain: studionet });

async function fund(a, gen) {
  const res = await fetch(RPC, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sim_fundAccount",
      params: [a.account.address, Number(gen * GEN)] }),
  }).then((r) => r.json());
  if (res.error) throw new Error("faucet failed: " + JSON.stringify(res.error));
  console.log(`funded ${a.name} ${a.account.address} with ${gen} GEN`);
}
for (const a of [owner, checker]) await fund(a, 30n);

async function send(a, label, call) {
  const estimate = await a.client.estimateTransactionFeesForWrite(call);
  const hash = await a.client.writeContract({
    ...call, fees: { distribution: estimate.distribution, feeValue: estimate.feeValue },
  });
  const tx = await a.client.waitForFinalization({ hash, interval: 3000, retries: 160 });
  if (!isSuccessful(tx)) throw new Error(`${label} failed: ${tx.statusName}`);
  console.log(`${a.name} ${label} OK ${hash}`);
  return tx;
}
async function sendExpectFail(a, label, call) {
  try {
    await send(a, label, call);
  } catch (e) {
    console.log(`${a.name} ${label} reverted as expected (${e.message})`);
    return;
  }
  throw new Error(`${label} should have reverted but succeeded`);
}
const read = (address, functionName, args = []) =>
  readClient.readContract({ address, functionName, args });

const code = readFileSync(new URL("../contracts/claimcheck.py", import.meta.url));
const deployEstimate = await owner.client.estimateTransactionFees();
const deployHash = await owner.client.deployContract({
  code, args: [],
  fees: { distribution: deployEstimate.distribution, feeValue: deployEstimate.feeValue },
});
const deployTx = await owner.client.waitForFinalization({ hash: deployHash, interval: 3000, retries: 160 });
if (!isSuccessful(deployTx)) throw new Error("deploy failed");
const address = deployTx.data?.contract_address ?? deployTx.to_address;
console.log("ClaimCheck:", address, "deploy tx:", deployHash);

const TRUE_CLAIM =
  "This domain is for use in illustrative examples in documents and " +
  "may be used without prior coordination or asking for permission.";

async function register(product, claimText, listing, evidence, interval = 0) {
  const id = Number(await read(address, "claim_count"));
  await send(owner, `register_claim ${id} ${product}`, {
    address, functionName: "register_claim",
    args: [product, claimText, listing, evidence, interval],
  });
  return id;
}
async function verify(id, expect) {
  await send(checker, `verify_claim ${id}`, {
    address, functionName: "verify_claim", args: [id],
  });
  const c = await read(address, "get_claim", [id]);
  console.log(`claim ${id}: verdict=${c.last_verdict} status=${c.status} ` +
    `version=${c.claim_version} reason="${c.last_reason}"`);
  const ok = Array.isArray(expect)
    ? expect.includes(c.last_verdict) : c.last_verdict === expect;
  if (!ok) throw new Error(`claim ${id} verdict ${c.last_verdict}, expected ${expect}`);
  return c;
}

// claim 0: claim matches the evidence page
const c0 = await register("Example Domain (supported)", TRUE_CLAIM,
  "https://example.com/", "https://example.org/");
await verify(c0, "SUPPORTED");

// claim 1: claim contradicts the evidence -> FALSE flag, then the
// owner publicly revises the claim text
const c1 = await register("Example Domain (false)",
  "Use of this domain in documents is forbidden without prior written " +
  "permission, and a fee of 50 dollars per month is charged.",
  "https://example.com/", "https://example.org/");
const flagged = await verify(c1, "FALSE");
if (flagged.status !== "FLAGGED") throw new Error("claim 1 should be FLAGGED");
await sendExpectFail(checker, "revise_claim by non-owner", {
  address, functionName: "revise_claim", args: [c1, TRUE_CLAIM],
});
await sendExpectFail(owner, "set_paused on flagged claim", {
  address, functionName: "set_paused", args: [c1, true],
});
await send(owner, "revise_claim 1", {
  address, functionName: "revise_claim", args: [c1, TRUE_CLAIM],
});
const revised = await read(address, "get_claim", [c1]);
console.log(`claim 1 after revise: status=${revised.status} ` +
  `version=${revised.claim_version} flags=${revised.false_flags}`);
if (revised.status !== "ACTIVE" || Number(revised.claim_version) !== 2)
  throw new Error("revise_claim did not clear the flag");
await verify(c1, ["SUPPORTED", "PARTIAL"]);

// claim 2: core true, exaggerated add-on the evidence contradicts
const c2 = await register("Example Domain (partial)",
  "This domain may be used in documents without asking permission, " +
  "and it is a fully supported production service you can rely on " +
  "for daily operations.",
  "https://example.com/", "https://example.org/");
await verify(c2, ["PARTIAL", "FALSE"]);

// claim 3: unfetchable evidence page
const c3 = await register("Ghost product", TRUE_CLAIM,
  "https://example.com/",
  "https://claimcheck-nonexistent-xyz.invalid/specs");
await verify(c3, "UNREACHABLE");

// claim 4: cooldown + pause + retire guards
const c4 = await register("Example Domain (guards)", TRUE_CLAIM,
  "https://example.com/", "https://example.org/", 3600);
await verify(c4, ["SUPPORTED", "PARTIAL"]);
await sendExpectFail(checker, "verify_claim during cooldown", {
  address, functionName: "verify_claim", args: [c4],
});
await send(owner, "set_paused 4 true", {
  address, functionName: "set_paused", args: [c4, true],
});
await send(owner, "set_paused 4 false", {
  address, functionName: "set_paused", args: [c4, false],
});
await send(owner, "retire_claim 4", {
  address, functionName: "retire_claim", args: [c4],
});
await sendExpectFail(checker, "verify_claim on retired claim", {
  address, functionName: "verify_claim", args: [c4],
});

const claims = Number(await read(address, "claim_count"));
const checks = Number(await read(address, "check_count"));
console.log(`DONE claims=${claims} checks=${checks} contract=${address}`);
mkdirSync(new URL("../evidence", import.meta.url), { recursive: true });
writeFileSync(new URL("../evidence/demo-result.json", import.meta.url),
  JSON.stringify({ contract: address, deployTx: deployHash, claims, checks,
    owner: owner.account.address, checker: checker.account.address }, null, 2));
