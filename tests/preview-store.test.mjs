import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import {
  addComment,
  addReply,
  ensurePlumbDir,
  LIMITS,
  listComments,
  loadScreen,
  removeComment,
  screenName,
  setResolved,
  StoreError,
} from "../scripts/preview-store.mjs";

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "plumb-store-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const rev = (number) => ({ kind: "revision", number });
const input = (over = {}) => ({ author: "A", via: "owner", text: "t", seen: rev(1), pin: null, ...over });
const reply = (over = {}) => ({ author: "Plumb", via: "agent", text: "done", ...over });
const fileOf = (screen) => join(dir, "comments", `${screen}.json`);
const stored = (screen) => JSON.parse(readFileSync(fileOf(screen), "utf8"));
const record = (id, over = {}) => ({ id, ...input(), at: "2026-12-24T10:00:00.000Z", replies: [], resolved: false, ...over });

function writeScreen(screen, comments, over = {}) {
  mkdirSync(join(dir, "comments"), { recursive: true });
  writeFileSync(fileOf(screen), JSON.stringify({ format: 1, screen, comments, ...over }));
}

test("a comment is trimmed, given an id and written to its screen's file", () => {
  const c = addComment(dir, "landing", { author: "  Ana ", via: "reviewer", text: " Hi ", seen: { kind: "release", number: 1 }, pin: null });
  assert.match(c.id, /^c[0-9a-f]{7}$/);
  assert.equal(c.author, "Ana");
  assert.equal(c.text, "Hi");
  assert.equal(c.resolved, false);
  assert.deepEqual(c.replies, []);
  assert.equal(new Date(c.at).toISOString(), c.at);
  assert.deepEqual(stored("landing"), { format: 1, screen: "landing", comments: [c] });
  assert.deepEqual(readdirSync(join(dir, "comments")), ["landing.json"], "no temporary file is left behind");
});

test("empty or over-long text and names are refused", () => {
  for (const bad of [{ text: "  " }, { text: "x".repeat(2001) }, { text: 5 }, { author: "" }, { author: "n".repeat(61) }, { via: "admin" }]) {
    assert.throws(() => addComment(dir, "landing", input(bad)), { code: "invalid" }, JSON.stringify(bad));
  }
  assert.throws(() => addComment(dir, "landing"), StoreError);
  assert.throws(() => addComment(dir, "landing", null), { code: "invalid" });
  assert.deepEqual(loadScreen(dir, "landing").comments, []);
  const longest = addComment(dir, "landing", input({ author: ` ${"n".repeat(LIMITS.name)} `, text: ` ${"x".repeat(LIMITS.text)} ` }));
  assert.equal(longest.author.length, 60);
  assert.equal(longest.text.length, 2000);
});

test("seen must be a release or revision with a whole number from 0", () => {
  for (const seen of [undefined, null, { kind: "draft", number: 1 }, rev(-1), rev(1.5), rev("1")]) {
    assert.throws(() => addComment(dir, "landing", input({ seen })), { code: "invalid" }, JSON.stringify(seen));
  }
  assert.deepEqual(addComment(dir, "landing", input({ seen: { ...rev(0), extra: 1 } })).seen, rev(0));
});

test("a pin must be a selector under 500 characters, fractions from 0 to 1 and a width from 100 to 8000", () => {
  const pin = { selector: "main > p", x: 0.5, y: 0.4, width: 1280 };
  const bad = [
    "main", {}, { ...pin, selector: "" }, { ...pin, selector: "a".repeat(500) }, { ...pin, selector: 1 },
    { ...pin, x: -0.1 }, { ...pin, x: 1.1 }, { ...pin, y: "0.4" }, { ...pin, y: Number.NaN },
    { ...pin, width: 99 }, { ...pin, width: 8001 },
  ];
  for (const value of bad) {
    assert.throws(() => addComment(dir, "landing", input({ pin: value })), { code: "invalid" }, JSON.stringify(value));
  }
  for (const value of [{ ...pin, selector: "a".repeat(499), x: 0, y: 1, width: 100 }, { ...pin, width: 8000 }]) {
    assert.deepEqual(addComment(dir, "landing", input({ pin: { ...value, extra: 1 } })).pin, value);
  }
  assert.equal(addComment(dir, "landing", input({ pin: undefined })).pin, null);
});

test("the 501st comment on a screen and the 51st reply are refused as full", () => {
  writeScreen("landing", Array.from({ length: LIMITS.comments - 1 }, (_, i) => record(`c${i}`)));
  const last = addComment(dir, "landing", input());
  assert.throws(() => addComment(dir, "landing", input()), { code: "full" });
  assert.equal(stored("landing").comments.length, 500);
  addComment(dir, "pricing", input());

  for (let i = 0; i < LIMITS.replies; i += 1) addReply(dir, last.id, reply());
  assert.throws(() => addReply(dir, last.id, reply()), { code: "full" });
  assert.equal(stored("landing").comments.at(-1).replies.length, 50);
});

test("reply, resolve and remove find a comment by id across screens, and report not-found", () => {
  addComment(dir, "about", input());
  const c = addComment(dir, "landing", input());

  const replied = addReply(dir, c.id, reply({ author: " Plumb ", text: " Moved " }));
  assert.equal(replied.id, c.id);
  assert.deepEqual({ ...replied.replies[0], at: "" }, { author: "Plumb", via: "agent", text: "Moved", at: "" });
  assert.deepEqual(stored("landing").comments[0], replied);
  assert.throws(() => addReply(dir, c.id, reply({ text: " " })), { code: "invalid" });
  assert.throws(() => addReply(dir, c.id, reply({ via: "admin" })), { code: "invalid" });
  assert.throws(() => addReply(dir, c.id, null), { code: "invalid" });

  assert.equal(setResolved(dir, c.id, true).resolved, true);
  assert.equal(stored("landing").comments[0].resolved, true);
  assert.equal(setResolved(dir, c.id, false).resolved, false);
  assert.throws(() => setResolved(dir, c.id, "yes"), { code: "invalid" });

  assert.equal(removeComment(dir, c.id), true);
  assert.deepEqual(stored("landing").comments, []);
  assert.equal(stored("about").comments.length, 1);
  assert.equal(removeComment(dir, c.id), false);
  assert.throws(() => addReply(dir, c.id, reply()), { code: "not-found" });
  assert.throws(() => setResolved(dir, c.id, true), { code: "not-found" });
  assert.throws(() => removeComment(dir, 7), { code: "invalid" });
});

test("a reply by the owner or a reviewer reopens a resolved comment, the agent's does not", () => {
  const { id } = addComment(dir, "landing", input());
  for (const [via, resolved] of [["owner", false], ["reviewer", false], ["agent", true]]) {
    setResolved(dir, id, true);
    assert.equal(addReply(dir, id, reply({ via })).resolved, resolved, via);
    assert.equal(stored("landing").comments[0].resolved, resolved, via);
  }
});

test("listComments leaves resolved ones out unless all is asked", () => {
  assert.deepEqual(listComments(dir), []);
  assert.throws(() => listComments(dir, null), { code: "invalid" });
  writeScreen("about", [record("c2", { at: "2026-12-24T12:00:00.000Z" })]);
  writeScreen("landing", [record("c1"), record("c3", { at: "2026-12-24T11:00:00.000Z", resolved: true })]);
  writeFileSync(join(dir, "comments", "notes.txt"), "not a comment file");

  assert.deepEqual(listComments(dir).map((c) => [c.id, c.screen]), [["c1", "landing"], ["c2", "about"]]);
  assert.deepEqual(listComments(dir, { all: true }).map((c) => c.id), ["c1", "c3", "c2"]);
});

test("a broken comment file is moved aside and an empty one is used", (t) => {
  const said = t.mock.method(process.stderr, "write", () => true);
  mkdirSync(join(dir, "comments"));
  writeFileSync(fileOf("landing"), "{not json");
  assert.deepEqual(loadScreen(dir, "landing"), { format: 1, screen: "landing", comments: [] });
  const [aside, ...rest] = readdirSync(join(dir, "comments"));
  assert.deepEqual(rest, []);
  assert.match(aside, /^landing\.json\.broken-\d+$/);
  assert.equal(readFileSync(join(dir, "comments", aside), "utf8"), "{not json");
  assert.equal(said.mock.callCount(), 1);
  assert.ok(said.mock.calls[0].arguments[0].includes(aside));
});

test("a file of the wrong shape (comments not a list, format not 1) is treated as broken", (t) => {
  t.mock.method(process.stderr, "write", () => true);
  const wrong = [
    { comments: {} },
    { format: 2 },
    { comments: [null] },
    { comments: [record("c1", { replies: "none" })] },
    { comments: [record("c1", { replies: [null] })] },
    { comments: [record("c1", { text: 4 })] },
    { comments: [record("c1", { seen: null })] },
    { comments: [record("c1", { pin: "main" })] },
    { comments: [record("c1", { resolved: "no" })] },
  ];
  for (const [i, over] of wrong.entries()) {
    writeScreen(`s${i}`, [], over);
    assert.deepEqual(loadScreen(dir, `s${i}`).comments, [], JSON.stringify(over));
    assert.equal(readdirSync(join(dir, "comments")).some((n) => n.startsWith(`s${i}.json.broken-`)), true, JSON.stringify(over));
  }
  writeFileSync(fileOf("bare"), "null");
  assert.deepEqual(loadScreen(dir, "bare").comments, []);
});

test("a screen that is not a plain name is refused before any file is touched", () => {
  for (const screen of ["../x", "a/b", "a\\b", ".hidden", "", undefined]) {
    assert.throws(() => loadScreen(dir, screen), { code: "invalid" }, String(screen));
    assert.throws(() => addComment(dir, screen, input()), { code: "invalid" }, String(screen));
  }
  assert.deepEqual(readdirSync(dir), []);
  assert.throws(() => listComments(undefined), { code: "invalid" });
});

test("ensurePlumbDir writes a .gitignore of * once and keeps an edited one", () => {
  const plumb = ensurePlumbDir(dir);
  assert.equal(plumb, join(dir, ".plumb"));
  assert.equal(readFileSync(join(plumb, ".gitignore"), "utf8"), "*\n");
  writeFileSync(join(plumb, ".gitignore"), "preview.json\n");
  assert.equal(ensurePlumbDir(dir), plumb);
  assert.equal(readFileSync(join(plumb, ".gitignore"), "utf8"), "preview.json\n");
  assert.throws(() => ensurePlumbDir(join(dir, "no-such-project")), { code: "invalid" });
  assert.throws(() => ensurePlumbDir(undefined), { code: "invalid" });
});

test("screenName refuses path parts, dot files and other extensions", () => {
  for (const bad of ["../x.html", ".hidden.html", "a/b.html", "a\\b.html", "x.htm", "x.html.bak", ".html", null]) {
    assert.equal(screenName(bad), null, String(bad));
  }
  assert.equal(screenName("landing.html"), "landing");
  assert.equal(screenName("Sign-up_v2.1.html"), "Sign-up_v2.1");
});
