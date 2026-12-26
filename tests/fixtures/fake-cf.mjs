// A stand-in for Cloudflare's program `cf`, which keeps its "account" in the file FAKE_CF names and uses no network.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const file = process.env.FAKE_CF;
const state = JSON.parse(readFileSync(file, "utf8"));
const args = process.argv.slice(2);
const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? null;
state.calls.push({ args, account, cwd: process.cwd() });
const save = () => writeFileSync(file, JSON.stringify(state));
save();

function fail(message) {
  process.stderr.write(`\n${JSON.stringify({ error: { kind: "command", message } })}\n`);
  process.exit(1);
}
if (state.signedOut) fail("No authentication token found.\n\nPlease set one of the following:\n  1. Set the CLOUDFLARE_API_TOKEN environment variable");

const command = args.filter((arg) => !arg.startsWith("-")).slice(0, 2).join(" ");
if (command === "accounts list") {
  process.stdout.write(JSON.stringify(state.accounts, null, 2));
} else if (command === "workers list") {
  process.stdout.write(JSON.stringify(Object.entries(state.workers).filter(([, one]) => one.account === account).map(([name]) => ({ id: "x", name })), null, 2));
} else if (command === "workers delete") {
  if (!args.includes("--force")) fail("Aborted.");
  if (state.refuseDelete) fail("Something went wrong at Cloudflare.");
  if (!state.workers[args[2]]) fail("This Worker does not exist on your account.");
  delete state.workers[args[2]];
  save();
} else if (args[0] === "deploy" && args.includes("--prebuilt")) {
  if (state.refuseDeploy) fail(state.refuseDeploy);
  const worker = ".cloudflare/output/v1/workers/default";
  const config = JSON.parse(readFileSync(`${worker}/worker.config.json`, "utf8"));
  const missing = Object.keys(config.manifest.modules).find((name) => !existsSync(`${worker}/bundle/${name}`));
  if (missing) fail(`no ${missing}`);
  const { KEYS } = JSON.parse(readFileSync(args[args.indexOf("--secrets-file") + 1], "utf8"));
  state.workers[config.name] = { account, config, keys: JSON.parse(KEYS) };
  save();
  process.stdout.write(`●  Deploy\n│  Deployed ${config.name} triggers\n│    https://${config.name}.fake-sub.workers.dev\n`);
} else fail(`unknown command ${args.join(" ")}`);
