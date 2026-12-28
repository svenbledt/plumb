import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import worker, { HOSTED, HostedPreview } from "../scripts/hosted-worker.mjs";
import { addressIsGone, callHosted, HostingError, hostLinks, newHosting, pullComments, readHosting, uploadRelease, writeHosting } from "../scripts/preview-hosting.mjs";
import { addComment, ensurePlumbDir, listComments, removeComment } from "../scripts/preview-store.mjs";
import { hostedPreview } from "./fixtures/cloudflare.mjs";
import { serveHosted } from "./fixtures/serve-hosted.mjs";
import "./fixtures/reroute.mjs";

const seen = { kind: "release", number: 1 };
let project;
let plumbDir;
let site;
let served;
let record;

beforeEach(async () => {
  project = mkdtempSync(join(tmpdir(), "plumb-hosting-"));
  plumbDir = ensurePlumbDir(project);
  const made = newHosting(plumbDir, { days: 14 });
  site = hostedPreview({ worker, HostedPreview, keys: made.keys });
  served = await serveHosted(site);
  process.env.PLUMB_TEST_HOSTED = served.url;
  record = { ...made, address: `https://${made.name}.example.workers.dev`, account: "0123456789abcdef0123456789abcdef" };
  writeHosting(plumbDir, record);
  await callHosted(record, "POST", "end", { ends: record.ends });
});
afterEach(async () => {
  await served.close();
  rmSync(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function released(number, files) {
  for (const [path, content] of Object.entries(files)) {
    const file = join(plumbDir, "released", String(number), path);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, content);
  }
}
const local = (text, screen = "home") => addComment(plumbDir, screen, { author: "Sam", via: "owner", text, seen });
const online = (text, screen = "home") => callHosted(record, "POST", "comments/add", { screen, author: "Ann", text, seen });
const texts = () => listComments(plumbDir, { all: true }).map(({ text }) => text).sort();
const failed = (code) => (error) => error instanceof HostingError && error.code === code;

test("a new record has a name that says nothing of the project, four different keys and its end", () => {
  assert.match(record.name, /^plumb-[a-z0-9]{8}$/);
  assert.equal(new Set(Object.values(record.keys)).size, 4);
  for (const key of Object.values(record.keys)) assert.match(key, /^[\w-]{22}$/);
  assert.ok(Math.abs(record.ends - Date.now() - 14 * 24 * 3600e3) < 60_000);
  assert.deepEqual(hostLinks(record), { host: `${record.address}/o/${record.keys.owner}/`, reviewers: `${record.address}/r/${record.keys.reviewer}/` });
});

test("the record is read back, for the user only, and one from another folder is told apart", () => {
  assert.deepEqual(readHosting(plumbDir), { record, foreign: false });
  if (process.platform !== "win32") assert.equal(statSync(join(plumbDir, "hosting.json")).mode & 0o777, 0o600);
  const other = mkdtempSync(join(tmpdir(), "plumb-copy-"));
  try {
    writeFileSync(join(ensurePlumbDir(other), "hosting.json"), readFileSync(join(plumbDir, "hosting.json")));
    assert.equal(readHosting(join(other, ".plumb")).foreign, true);
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
});

test("a record that leads anywhere but to a Worker of Plumb's is not taken", () => {
  for (const change of [
    { address: "https://plumb-abcdefgh.example.com" }, { address: "https://evil.example/?.workers.dev" }, { address: "http://plumb-abcdefgh.me.workers.dev" }, { address: "https://plumb-otherone.me.workers.dev" }, { account: null }, { address: "http://127.0.0.1:80" },
    { name: "my-shop" }, { name: "--force" }, { account: "x; rm" }, { keys: { ...record.keys, agent: "" } }, { ends: "soon" }, { known: "all" },
  ]) {
    writeFileSync(join(plumbDir, "hosting.json"), JSON.stringify({ ...record, ...change }));
    assert.throws(() => readHosting(plumbDir), failed("unreadable"), JSON.stringify(change));
  }
  rmSync(join(plumbDir, "hosting.json"));
  assert.equal(readHosting(plumbDir), null);
});

test("a release goes up whole, with the comments on its screens and not those on others", async () => {
  local("On home");
  local("Not shown yet", "draft");
  const film = Buffer.alloc(HOSTED.part + 3, 7);
  released(1, { "home.html": "<h1>Home</h1>", "img/film.mp4": film });
  await uploadRelease(record, plumbDir, 1);
  const state = await callHosted(record, "GET", "state");
  assert.deepEqual([state.release, state.screens, state.commented], [1, ["home"], ["home"]]);
  const answer = await fetch(`${served.url}/f/${record.keys.files}/img/film.mp4`);
  assert.deepEqual(Buffer.from(await answer.arrayBuffer()), film);

  released(2, { "home.html": "<h1>Home</h1>", "draft.html": "<h1>Draft</h1>" });
  await uploadRelease(readHosting(plumbDir).record, plumbDir, 2);
  assert.deepEqual((await callHosted(record, "GET", "state")).commented, ["draft", "home"]);
});

test("fetching brings the hosted comments, keeps the local ones and drops those deleted online", async () => {
  released(1, { "home.html": "<h1>Home</h1>" });
  local("Went up");
  await uploadRelease(record, plumbDir, 1);
  const theirs = await online("From a customer");
  await pullComments(readHosting(plumbDir).record, plumbDir);
  assert.deepEqual(texts(), ["From a customer", "Went up"]);
  local("Only here", "draft");
  await callHosted(record, "DELETE", `comments/${theirs.id}`);
  await pullComments(readHosting(plumbDir).record, plumbDir);
  assert.deepEqual(texts(), ["Only here", "Went up"]);
});

test("a comment's moment goes up with it and comes back with the others'", async () => {
  const moment = { width: 390, height: 700, scrollbar: 0, dark: true, x: 0, y: 812, scrolled: [], animations: [], media: [], state: null };
  addComment(plumbDir, "home", { author: "Sam", via: "owner", text: "mine", seen, moment });
  released(1, { "home.html": "<h1>Bread</h1>" });
  await uploadRelease(record, plumbDir, 1);
  await callHosted(record, "POST", "comments/add", { screen: "home", author: "Ann", text: "theirs", seen, moment: { ...moment, y: 4 } });
  await pullComments(readHosting(plumbDir).record, plumbDir);
  assert.deepEqual(listComments(plumbDir).map(({ text, moment: kept }) => [text, kept.y]), [["mine", 812], ["theirs", 4]]);
});

test("a comment deleted online does not go up again with the next release", async () => {
  released(1, { "home.html": "<h1>Home</h1>" });
  const { id } = local("Settled");
  await uploadRelease(record, plumbDir, 1);
  await callHosted(record, "DELETE", `comments/${id}`);
  released(2, { "home.html": "<h1>Home 2</h1>" });
  await uploadRelease(readHosting(plumbDir).record, plumbDir, 2);
  assert.deepEqual((await callHosted(record, "GET", "comments?screen=home")).comments, []);
});

test("once Cloudflare has deleted the comments, the local ones stay", async () => {
  released(1, { "home.html": "<h1>Home</h1>" });
  local("Keep me");
  await uploadRelease(record, plumbDir, 1);
  await pullComments(readHosting(plumbDir).record, plumbDir);
  await site.storage.deleteAll();
  await pullComments(readHosting(plumbDir).record, plumbDir);
  assert.deepEqual(texts(), ["Keep me"]);
});

test("without a connection the call says so and no comment changes", async () => {
  local("Keep me");
  served.mode = "offline";
  await assert.rejects(pullComments(record, plumbDir), failed("offline"));
  served.mode = "removed";
  await assert.rejects(pullComments(record, plumbDir), failed("gone"));
  assert.deepEqual(texts(), ["Keep me"]);
});

test("a design past the limits is refused before anything goes up", async () => {
  released(1, Object.fromEntries(Array.from({ length: HOSTED.files + 1 }, (_, n) => [`${n}.txt`, ""])));
  const before = served.asked.length;
  await assert.rejects(uploadRelease(record, plumbDir, 1), failed("too-many-files"));
  assert.equal(served.asked.length, before);
});

test("an address counts as gone only when it answers and is not Plumb's any more", async () => {
  assert.equal(await addressIsGone(record), false);
  served.mode = "offline";
  assert.equal(await addressIsGone(record), false, "no answer proves nothing");
  served.mode = "removed";
  assert.equal(await addressIsGone(record), true);
});
