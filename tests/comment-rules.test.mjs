import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { LIMITS, StoreError, makeComment, mergeComments, parseScreen, pushReply, readMoment, screenName } from "../scripts/comment-rules.mjs";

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
  assert.deepEqual(Object.keys(comment), ["id", "author", "via", "text", "at", "seen", "pin", "moment", "replies", "resolved"]);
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

const MOMENT = {
  width: 1440, height: 810, scrollbar: 15, dark: false, x: 0, y: 5210.5,
  scrolled: [{ selector: "#list", x: 0, y: 40 }],
  animations: [{ selector: "h1", pseudo: "::before", name: "spin", time: 1234.5 }, { selector: "h1", pseudo: null, name: "", time: -20 }],
  media: [{ selector: "video", time: 3.2 }],
  state: '{"place":1.9}',
};

test("a comment keeps its moment, copied field by field, and works without one", () => {
  const more = { ...MOMENT, extra: 1, scrolled: [{ ...MOMENT.scrolled[0], extra: 1 }] };
  assert.deepEqual(makeComment([], fields({ moment: more })).moment, MOMENT);
  for (const none of [null, undefined]) assert.equal(makeComment([], fields({ moment: none })).moment, null);
  const before = makeComment([], fields());
  delete before.moment;
  assert.deepEqual(parseScreen(JSON.stringify({ format: 1, comments: [before] })), [before], "one from before 0.9.0");
});

test("a moment that is not one is refused, and a reader takes it for none", () => {
  const one = { selector: "p", x: 0, y: 0 };
  const wrong = [
    { width: 99 }, { width: "390" }, { height: 0 }, { height: 8001 }, { scrollbar: -1 }, { scrollbar: 101 }, { dark: 1 },
    { x: NaN }, { y: Infinity }, { y: 1e8 }, { y: null },
    { scrolled: null }, { scrolled: [null] }, { scrolled: [{ ...one, selector: "" }] }, { scrolled: [{ ...one, selector: "a".repeat(500) }] },
    { scrolled: [{ ...one, y: "4" }] }, { scrolled: Array(21).fill(one) },
    { animations: [{ selector: "p", pseudo: "before", name: "", time: 0 }] }, { animations: [{ selector: "p", pseudo: null, name: 4, time: 0 }] },
    { animations: [{ selector: "p", pseudo: null, name: "", time: 1e10 }] }, { animations: Array(101).fill(MOMENT.animations[0]) },
    { media: [{ selector: "video", time: -1 }] }, { media: Array(21).fill(MOMENT.media[0]) },
    { state: {} }, { state: "x".repeat(4001) }, { state: JSON.stringify("\u754c".repeat(1400)) }, { state: "{not json" },
  ];
  for (const change of wrong) {
    assert.throws(() => makeComment([], fields({ moment: { ...MOMENT, ...change } })), refused("invalid"), JSON.stringify(change));
    assert.equal(readMoment({ ...MOMENT, ...change }), null, JSON.stringify(change));
  }
  for (const value of [undefined, null, 5, "x", [], {}]) assert.equal(readMoment(value), null);
  assert.throws(() => makeComment([], fields({ moment: 5 })), refused("invalid"));
});

test("a moment is 8 KB at most, counted as it is sent", () => {
  const animations = (size) => Array(20).fill({ selector: "p", pseudo: null, name: "\u00e9".repeat(size), time: 0 });
  assert.notEqual(readMoment({ ...MOMENT, animations: animations(100) }), null);
  assert.equal(readMoment({ ...MOMENT, animations: animations(190) }), null);
});

test("a moment that cannot be read does not take the whole comment file with it", () => {
  const comment = { ...makeComment([], fields()), moment: { width: "wide" } };
  assert.deepEqual(parseScreen(JSON.stringify({ format: 1, comments: [comment] })), [comment]);
});
