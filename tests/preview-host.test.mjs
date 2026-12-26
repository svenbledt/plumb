import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import worker, { HostedPreview } from "../scripts/hosted-worker.mjs";
import { findCf } from "../scripts/preview-cloud.mjs";
import { parseArgs } from "../scripts/preview.mjs";
import { addComment, ensurePlumbDir, listComments } from "../scripts/preview-store.mjs";
import { hostedPreview } from "./fixtures/cloudflare.mjs";
import { serveHosted } from "./fixtures/serve-hosted.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "..", "scripts", "preview.mjs");
const reroute = pathToFileURL(join(here, "fixtures", "reroute.mjs")).href;
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const OTHER = "fedcba9876543210fedcba9876543210";
const DAY = 24 * 3600e3;
const seen = { kind: "release", number: 1 };

let base;
let project;
let plumbDir;
let cfDir;
let stateFile;
let site;
let served;

const cloud = () => JSON.parse(readFileSync(stateFile, "utf8"));
const setCloud = (change) => writeFileSync(stateFile, JSON.stringify({ ...cloud(), ...change }));
const record = () => JSON.parse(readFileSync(join(plumbDir, "hosting.json"), "utf8"));
const hosted = () => Object.values(cloud().workers)[0];

function installCf(folder, change = {}) {
  const at = join(folder, "node_modules", "cf");
  mkdirSync(join(at, "bin"), { recursive: true });
  writeFileSync(join(at, "package.json"), JSON.stringify({ name: "cf", version: "1.4.0", type: "module", repository: { url: "git+https://github.com/cloudflare/cf.git" }, bin: { cf: "./bin/cf" }, ...change }));
  copyFileSync(join(here, "fixtures", "fake-cf.mjs"), join(at, "bin", "cf"));
}

beforeEach(async () => {
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "plumb-host-")));
  project = join(base, "project");
  mkdirSync(join(project, "design"), { recursive: true });
  writeFileSync(join(project, "design", "home.html"), "<h1>One</h1>");
  plumbDir = ensurePlumbDir(project);
  mkdirSync(join(plumbDir, "released", "1"), { recursive: true });
  writeFileSync(join(plumbDir, "released", "1", "home.html"), "<h1>One</h1>");
  cfDir = join(base, "bin");
  installCf(cfDir);
  stateFile = join(base, "cloud.json");
  writeFileSync(stateFile, JSON.stringify({ accounts: [{ id: ACCOUNT, name: "Mine" }], workers: {}, calls: [] }));
  site = hostedPreview({ worker, HostedPreview, keys: () => hosted()?.keys });
  served = await serveHosted(site);
  served.isUp = () => hosted() !== undefined;
});

afterEach(async () => {
  if (existsSync(join(plumbDir, "preview.json"))) await run("stop");
  await served.close();
  rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function runWith(env, ...args) {
  const child = spawn(process.execPath, [script, ...args], {
    cwd: project,
    env: { ...process.env, PATH: `${cfDir}${delimiter}${dirname(process.execPath)}`, Path: undefined, FAKE_CF: stateFile, PLUMB_TEST_HOSTED: served.url, NODE_OPTIONS: `--import "${reroute}"`, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60_000,
  });
  const output = { stdout: "", stderr: "" };
  for (const name of ["stdout", "stderr"]) child[name].setEncoding("utf8").on("data", (chunk) => (output[name] += chunk));
  const [status] = await once(child, "close");
  return { status, ...output };
}
const run = (...args) => runWith({}, ...args);
async function good(...args) {
  const result = await run(...args);
  assert.equal(result.status, 0, `${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}
const local = (text, screen = "home") => addComment(plumbDir, screen, { author: "Sam", via: "owner", text, seen });
const texts = () => listComments(plumbDir, { all: true }).map(({ text }) => text).sort();
const post = async (path, body) => {
  const answer = await fetch(`${served.url}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assert.equal(answer.status, 201);
  return answer.json();
};
const customer = (text) => post(`/r/${record().keys.reviewer}/api/comments`, { screen: "home", author: "Ann", text });

test("host takes days, share takes hours, and each its own range", () => {
  assert.equal(parseArgs(["host"]).days, 14);
  assert.equal(parseArgs(["host", "--for", "60"]).days, 60);
  assert.throws(() => parseArgs(["host", "--for", "61"]), /from 1 to 60/);
  assert.equal(parseArgs(["share"]).hours, 24);
  assert.throws(() => parseArgs(["host", "--account", "me"]), /--account/);
  assert.throws(() => parseArgs(["unhost", "--name", "my-shop"]), /--name/);
  assert.throws(() => parseArgs(["status", "--find"]), /takes no --find/);
});

test("only Cloudflare's own cf is found, never one of the same name", () => {
  const env = (folder) => ({ PATH: folder });
  assert.equal(findCf(env(cfDir), project).version, "1.4.0");
  for (const [n, change] of [{ repository: { url: "git+https://github.com/cloudfoundry/cli.git" } }, { repository: { url: "https://github.com/cloudflare/cf.evil.example" } }, { name: "other" }].entries()) {
    const folder = join(base, `other-${n}`);
    installCf(folder, change);
    assert.equal(findCf(env(folder), project), null);
  }
  installCf(project);
  assert.equal(findCf(env(project), project), null, "not from the project");
});

test("host puts the release online on the account and prints the links and the end", async () => {
  local("From before");
  const out = await good("host");
  const { name, keys, ends, account } = record();
  assert.equal(out, `host: https://${name}.fake-sub.workers.dev/o/${keys.owner}/\nreviewers: https://${name}.fake-sub.workers.dev/r/${keys.reviewer}/\nends: ${new Date(ends).toISOString()}\n`);
  assert.ok(Math.abs(ends - Date.now() - 14 * DAY) < 120_000);
  assert.equal(account, ACCOUNT);
  const { config } = hosted();
  assert.equal(config.workersDev, true);
  assert.equal(config.previewUrls, false, "no second public address per version");
  assert.match(await (await fetch(`${served.url}/f/${keys.files}/home.html`)).text(), /<h1>One<\/h1>/);
  assert.deepEqual((await site.fetch(`/r/${keys.reviewer}/api/state?screen=home`).then((answer) => answer.json())).comments.map(({ text }) => text), ["From before"]);
  assert.doesNotMatch(JSON.stringify(cloud().calls), new RegExp(Object.values(keys).join("|")), "no secret on a command line, which other programs can read");
  for (const { cwd } of cloud().calls) assert.equal(existsSync(cwd), false, "the folder with the secrets is gone");
});

test("host again moves the end, keeps the address and does not set up a second page", async () => {
  await good("host", "--for", "2");
  const { name, ends } = record();
  await good("host", "--for", "30");
  assert.equal(record().name, name);
  assert.ok(record().ends - ends > 27 * DAY);
  assert.equal(cloud().calls.filter(({ args }) => args[0] === "deploy").length, 1);
});

test("a setup that broke off is taken up again under its name, or removed", async () => {
  setCloud({ refuseDeploy: "You need a workers.dev subdomain. Register one here: https://dash.cloudflare.com/x/workers/onboarding" });
  const failed = await run("host");
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /workers\/onboarding/);
  const { name, address } = record();
  assert.equal(address, null);
  setCloud({ refuseDeploy: null });
  await good("host");
  assert.equal(record().name, name);
});

test("what is missing is said in one line: a release, the program, the sign-in, the account", async () => {
  const says = async (pattern, status, env = {}, ...args) => {
    const result = await runWith(env, "host", ...args);
    assert.equal(result.status, status, result.stderr);
    assert.match(result.stderr, pattern);
    assert.equal(result.stderr.trim().split("\n").length, 1);
  };
  await says(/program cf was not found/, 2, { PATH: dirname(process.execPath) });
  setCloud({ signedOut: true });
  await says(/cf auth login/, 1);
  setCloud({ signedOut: false, accounts: [{ id: ACCOUNT, name: "Mine" }, { id: OTHER, name: "Work\u001b[31m" }] });
  await says(new RegExp(`several accounts.*${ACCOUNT} \\(Mine\\).*${OTHER} \\(Work`), 1);
  assert.equal(existsSync(join(plumbDir, "hosting.json")), false);
  await good("host", "--account", OTHER);
  assert.equal(hosted().account, OTHER);
  await good("unhost");
  rmSync(join(plumbDir, "released"), { recursive: true });
  await says(/nothing is released yet/, 1);
});

test("unhost closes the page, brings the comments home, deletes the Worker and forgets it", async () => {
  await good("host");
  await customer("Last words");
  assert.equal(await good("unhost"), "hosted: none\n");
  assert.deepEqual(cloud().workers, {});
  assert.deepEqual(texts(), ["Last words"]);
  assert.equal(existsSync(join(plumbDir, "hosting.json")), false);
  const asked = served.asked.map((line) => line.replace(/\?.*/, ""));
  assert.ok(asked.indexOf("POST /a/close") < asked.lastIndexOf("GET /a/comments"), "closed first, or a comment could come in between");
  assert.equal(await good("unhost"), "hosted: none\n");
});

test("unhost deletes nothing when the comments cannot be fetched", async () => {
  await good("host");
  served.mode = "offline";
  const { status, stderr } = await run("unhost");
  assert.equal(status, 1);
  assert.match(stderr, /nothing was deleted.*cannot be reached/);
  assert.equal(Object.keys(cloud().workers).length, 1);
  assert.ok(record());
});

test("a deletion that Cloudflare refuses keeps the record; one made in the dashboard counts as done", async () => {
  await good("host");
  setCloud({ refuseDelete: true });
  const { status, stderr } = await run("unhost");
  assert.equal(status, 1);
  assert.match(stderr, /Something went wrong at Cloudflare/);
  assert.ok(record());
  setCloud({ refuseDelete: false, workers: {} });
  assert.equal(await good("unhost"), "hosted: none\n");
});

test("unhost --find lists Plumb's Workers only, and one can be deleted by its name", async () => {
  await good("host");
  const { name } = record();
  setCloud({ workers: { ...cloud().workers, "my-shop": { account: ACCOUNT } } });
  rmSync(join(plumbDir, "hosting.json"));
  assert.equal(await good("unhost", "--find"), `${name}\n`);
  assert.equal(await good("unhost", "--name", name), `deleted: ${name}\n`);
  assert.deepEqual(Object.keys(cloud().workers), ["my-shop"]);
  assert.equal(await good("unhost", "--find"), "no hosted previews\n");
});

test("a record that came with a copied project is shown and used only when the user says so", async () => {
  await good("host");
  writeFileSync(join(plumbDir, "hosting.json"), JSON.stringify({ ...record(), folder: "1:1" }));
  assert.match(await good("status"), /^hosted: moved$/m);
  for (const command of ["host", "unhost"]) {
    const { status, stderr } = await run(command);
    assert.equal(status, 1);
    assert.match(stderr, /another folder.*--moved/);
  }
  assert.equal(Object.keys(cloud().workers).length, 1);
  await good("unhost", "--moved");
  assert.deepEqual(cloud().workers, {});
});

test("without a server, status, comments, reply, resolve and remove work on the hosted preview", async () => {
  await good("host");
  const { keys, name, ends } = record();
  assert.equal(await good("status"), `no preview server is running\nhosted: live\nhost: https://${name}.fake-sub.workers.dev/o/${keys.owner}/\nreviewers: https://${name}.fake-sub.workers.dev/r/${keys.reviewer}/\nhosted until: ${new Date(ends).toISOString()}\n`);
  const { id } = await customer("Too dark");
  assert.match(await good("comments"), /Ann \(reviewer, release 1\)[\s\S]*Too dark/);
  await good("reply", id, "Lighter now");
  await good("resolve", id);
  const online = async () => (await (await site.fetch(`/r/${keys.reviewer}/api/state?screen=home`)).json()).comments;
  assert.deepEqual((await online()).map(({ resolved, replies }) => [resolved, replies.map(({ author, via, text }) => [author, via, text])]), [[true, [["Plumb", "agent", "Lighter now"]]]]);
  await good("remove", id);
  assert.deepEqual(await online(), []);
  assert.deepEqual(texts(), []);
  assert.match((await run("reply", "c0000000", "Hm")).stderr, /no comment has that id/);
});

test("a comment on a screen that is not online yet is answered in the project", async () => {
  await good("host");
  const { id } = local("Only here", "draft");
  await good("resolve", id);
  assert.equal(listComments(plumbDir, { all: true })[0].resolved, true);
});

test("without a connection comments says so and shows the last copy", async () => {
  await good("host");
  await customer("Too dark");
  await good("comments");
  served.mode = "offline";
  const { status, stdout, stderr } = await run("comments");
  assert.equal(status, 0);
  assert.match(stdout, /Too dark/);
  assert.match(stderr, /cannot be reached.*last/);
  assert.match(await good("status"), /^hosted: unreachable$/m);
});

test("with a server running, a release goes online, the local page has the hosted comments, and share is refused", async () => {
  await good("host");
  const owner = /owner: (\S+)/.exec(await good("serve", "--port", "0"))[1];
  writeFileSync(join(project, "design", "home.html"), "<h1>Two</h1>");
  assert.equal(await good("release"), "released: 2\nhosted: 2\n");
  const { keys } = record();
  assert.match(await (await fetch(`${served.url}/f/${keys.files}/home.html`)).text(), /<h1>Two<\/h1>/);

  const made = await fetch(`${owner}api/comments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ screen: "home", author: "Sam", text: "Mine" }) });
  assert.equal(made.status, 201);
  const online = async () => (await (await site.fetch(`/r/${keys.reviewer}/api/state?screen=home`)).json()).comments;
  assert.deepEqual((await online()).map(({ text, via }) => [text, via]), [["Mine", "owner"]]);
  const { id } = await customer("Theirs");
  const answered = await fetch(`${owner}api/comments/${id}/replies`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ author: "Sam", text: "Yes" }) });
  assert.equal(answered.status, 201);
  const state = await (await fetch(`${owner}api/state?screen=home`)).json();
  assert.deepEqual(state.comments.map(({ text, replies }) => [text, replies.length]), [["Mine", 0], ["Theirs", 1]]);
  assert.equal((await fetch(`${owner}api/comments/${id}`, { method: "DELETE" })).status, 204);
  assert.deepEqual((await online()).map(({ text }) => text), ["Mine"]);

  served.mode = "offline";
  const lost = await fetch(`${owner}api/comments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ screen: "home", author: "Sam", text: "Lost?" }) });
  assert.deepEqual([lost.status, await lost.json()], [502, { error: "hosted-offline" }]);
  served.mode = "up";

  const shared = await runWith({ PLUMB_TUNNEL: process.execPath }, "share");
  assert.equal(shared.status, 1);
  assert.match(shared.stderr, /is hosted.*unhost/);
  assert.match(await good("stop"), /^stopped\nthe hosted page stays online until /);
});

test("once the preview has ended, status says so and host brings it back at the same address", async () => {
  await good("host");
  const { name } = record();
  await site.storage.put("meta", { ...(await site.storage.get("meta")), ends: Date.now() - 1 });
  assert.match(await good("status"), /^hosted: ended$/m);
  await good("host");
  assert.equal(record().name, name);
  assert.match(await good("status"), /^hosted: live$/m);
});

test("a page whose time was long over comes back with the comments, and none is lost here", async () => {
  await good("host");
  await customer("Too dark");
  await good("comments");
  await site.storage.deleteAll();
  await good("host");
  assert.match(await good("comments"), /Too dark/);
  const { comments } = await (await site.fetch(`/r/${record().keys.reviewer}/api/state?screen=home`)).json();
  assert.deepEqual(comments.map(({ text }) => text), ["Too dark"]);
});

test("host puts a page up anew that was deleted in the dashboard", async () => {
  await good("host");
  await customer("Too dark");
  await good("comments");
  setCloud({ workers: {} });
  await site.storage.deleteAll();
  assert.match(await good("status"), /^hosted: gone$/m);
  await good("host");
  assert.match(await good("status"), /^hosted: live$/m);
  assert.match(await good("comments"), /Too dark/);
});

test("unhost deletes nothing while the page is on the account and only its address is dead", async () => {
  await good("host");
  await customer("Not fetched yet");
  served.mode = "removed";
  const { status, stderr } = await run("unhost");
  assert.equal(status, 1);
  assert.match(stderr, /nothing was deleted.*still on the account.*run host/);
  assert.equal(Object.keys(cloud().workers).length, 1);
  assert.ok(record());
});

test("a longer time counts only once the page has it", async () => {
  await good("host", "--for", "2");
  const { ends } = record();
  served.mode = "offline";
  const { status, stderr } = await run("host", "--for", "30");
  assert.equal(status, 1);
  assert.match(stderr, /cannot be reached/);
  assert.equal(record().ends, ends);
});

test("a release while the preview has ended says what to do, and not that an older version shows", async () => {
  await good("host");
  await good("serve", "--port", "0");
  await site.storage.put("meta", { ...(await site.storage.get("meta")), ends: Date.now() - 1 });
  const { status, stdout, stderr } = await run("release");
  assert.equal(status, 1);
  assert.equal(stdout, "released: 2\n");
  assert.match(stderr, /is not online: .*has ended; run host again/);
});

test("a moved record whose page is not on the account is not contacted", async () => {
  await good("host");
  writeFileSync(join(plumbDir, "hosting.json"), JSON.stringify({ ...record(), folder: "1:1" }));
  setCloud({ workers: {} });
  served.isUp = undefined;
  const asked = served.asked.length;
  const refused = await run("host", "--moved");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /not on this Cloudflare account/);
  assert.equal(await good("unhost", "--moved"), "hosted: none\n");
  assert.equal(served.asked.length, asked, "its key and the comments went nowhere");
});

test("a file the hosted page would refuse is named before anything goes online", async () => {
  writeFileSync(join(plumbDir, "released", "1", ".odd.png"), "x");
  const { status, stderr } = await run("host");
  assert.equal(status, 1);
  assert.match(stderr, /"\.odd\.png"/);
  assert.equal(cloud().calls.length, 0);
});
