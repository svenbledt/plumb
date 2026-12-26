import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LIMITS, StoreError, makeComment, mergeComments, parseScreen, pushReply, screenName } from "../scripts/comment-rules.mjs";

const seen = { kind: "release", number: 1 };
const fields = (more = {}) => ({ author: "Ann", via: "reviewer", text: "Too dark", seen, ...more });
const refused = (code) => (error) => error instanceof StoreError && error.code === code;
const at = (id, second, more = {}) => ({ ...makeComment([], fields()), id, at: `2026-12-26T10:00:0${second}.000Z`, ...more });

test("the rules import nothing, so that they also run where there is no Node", () => {
  const source = readFileSync(new URL("../scripts/comment-rules.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bimport\b|\bprocess\.|\bBuffer\b/);
});

test("a new comment has the fields of the comment file", () => {
  const comment = makeComment([], fields({ text: "  Too dark  ", extra: "no" }));
  assert.match(comment.id, /^c[0-9a-f]{7}$/);
  assert.equal(comment.text, "Too dark");
  assert.deepEqual(Object.keys(comment), ["id", "author", "via", "text", "at", "seen", "pin", "replies", "resolved"]);
  assert.deepEqual(parseScreen(JSON.stringify({ format: 1, screen: "home", comments: [comment] })), [comment]);
});

test("a comment past a limit is refused", () => {
  assert.throws(() => makeComment([], fields({ text: "x".repeat(LIMITS.text + 1) })), refused("invalid"));
  assert.throws(() => makeComment([], fields({ author: " " })), refused("invalid"));
  assert.throws(() => makeComment([], fields({ via: "admin" })), refused("invalid"));
  assert.throws(() => makeComment(Array(LIMITS.comments).fill({}), fields()), refused("full"));
});

test("a person's reply reopens a comment, the agent's does not", () => {
  const comment = { ...makeComment([], fields()), resolved: true };
  pushReply(comment, { author: "Agent", via: "agent", text: "Done" });
  assert.equal(comment.resolved, true);
  pushReply(comment, { author: "Sam", via: "owner", text: "Not yet" });
  assert.equal(comment.resolved, false);
  assert.equal(comment.replies.length, 2);
  comment.replies = Array(LIMITS.replies).fill(comment.replies[0]);
  assert.throws(() => pushReply(comment, { author: "Sam", via: "owner", text: "More" }), refused("full"));
});

test("merging takes the hosted state and keeps what is only local, in order of time", () => {
  const merged = mergeComments([at("c1", 1), at("c3", 3)], [at("c1", 1, { resolved: true }), at("c2", 2)], []);
  assert.deepEqual(merged.map(({ id, resolved }) => [id, resolved]), [["c1", true], ["c2", false], ["c3", false]]);
});

test("merging does not bring back a comment that was deleted on the hosted page", () => {
  assert.deepEqual(mergeComments([at("c1", 1), at("c2", 2)], [], ["c1"]).map(({ id }) => id), ["c2"]);
});

test("only a plain html name is a screen", () => {
  assert.equal(screenName("home.html"), "home");
  for (const name of ["../home.html", ".html", "home.css", null]) assert.equal(screenName(name), null);
});
