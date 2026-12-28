import assert from "node:assert/strict";
import { mock, test } from "node:test";
import worker, { HOSTED, HostedPreview } from "../scripts/hosted-worker.mjs";
import { pageStamp } from "../scripts/preview-page.mjs";
import { hostedPreview } from "./fixtures/cloudflare.mjs";

const DAY = 24 * 3600e3;
const NOW = Date.UTC(2026, 11, 26);
const keys = { owner: "owner-secret", reviewer: "reviewer-secret", files: "files-secret", agent: "agent-secret" };
const home = "<!doctype html><html><body><h1>Home</h1></body></html>";
const bytes = (value) => new TextEncoder().encode(value);

function setUp(t) {
  mock.timers.enable({ apis: ["Date"], now: NOW });
  t.after(() => mock.timers.reset());
  const site = hostedPreview({ worker, HostedPreview, keys });
  const call = async (method, path, body, headers = {}) => {
    const raw = body instanceof Uint8Array;
    const type = raw ? {} : { "Content-Type": "application/json" };
    const answer = await site.fetch(path, { method, headers: { ...type, ...headers }, body: raw || body === undefined ? body : JSON.stringify(body) });
    const words = await answer.text();
    return { status: answer.status, headers: answer.headers, words, value: words.startsWith("{") || words.startsWith("[") ? JSON.parse(words) : null };
  };
  const agent = (method, path, body) => call(method, `/a/${path}`, body, { Authorization: `Bearer ${keys.agent}` });
  const release = async (number, files) => {
    const entries = Object.entries(files).map(([path, content]) => [path, typeof content === "string" ? bytes(content) : content]);
    const begun = await agent("POST", "upload", { number, files: entries.map(([path, { length }]) => ({ path, size: length })) });
    assert.equal(begun.status, 201, begun.words);
    for (const [index, [, content]] of entries.entries()) {
      for (let part = 0; part * HOSTED.part < content.length; part += 1) {
        const sent = await agent("PUT", `upload/${begun.value.upload}/${index}/${part}`, content.slice(part * HOSTED.part, (part + 1) * HOSTED.part));
        assert.equal(sent.status, 204, sent.words);
      }
    }
    return agent("POST", `upload/${begun.value.upload}/done`);
  };
  const live = async (files = { "home.html": home }) => {
    assert.equal((await agent("POST", "end", { ends: NOW + 14 * DAY })).status, 200);
    assert.equal((await release(1, files)).status, 200);
  };
  return { site, call, agent, release, live };
}

const owner = (path = "") => `/o/${keys.owner}/${path}`;
const reviewer = (path = "") => `/r/${keys.reviewer}/${path}`;
const written = { screen: "home", author: "Ann", text: "Too dark", pin: null };

test("a stranger gets 404 and never reaches the object", async (t) => {
  const { site, call } = setUp(t);
  for (const path of ["/", "/robots.txt", "/o/wrong/", `/o/${keys.reviewer}/`, `/r/${keys.files}/`, "/a/state", `/f/${keys.owner}/home.html`]) {
    assert.equal((await call("GET", path)).status, 404, path);
  }
  assert.equal((await call("GET", "/a/state", undefined, { Authorization: "Bearer wrong" })).status, 404);
  assert.equal(site.objectCalls, 0);
});

test("without its keys the Worker answers nobody", async () => {
  const answer = await worker.fetch(new Request("https://x.example/o/undefined/"), {}, {});
  assert.equal(answer.status, 404);
});

test("both links show the page, which is not to be indexed or framed", async (t) => {
  const { call } = setUp(t);
  for (const link of [owner(), reviewer()]) {
    const { status, headers, words } = await call("GET", link);
    assert.equal(status, 200);
    assert.equal(headers.get("X-Frame-Options"), "DENY");
    assert.equal(headers.get("X-Robots-Tag"), "noindex");
    assert.equal(headers.get("Referrer-Policy"), "no-referrer");
    assert.match(words, new RegExp(`/f/${keys.files}/`));
  }
  assert.doesNotMatch((await call("GET", reviewer())).words, /data-action="reply"/);
  assert.doesNotMatch((await call("GET", owner())).words, new RegExp(keys.agent));
});

test("a release is shown once it is whole, and the next one replaces it", async (t) => {
  const { site, call, agent, release, live } = setUp(t);
  await live({ "home.html": home, "img/logo.svg": "<svg/>", ".env": "x" }).catch(() => {});
  assert.equal((await call("GET", reviewer("api/state"))).value.revision, 0, "a hidden file is refused");
  await live({ "home.html": home, "img/logo.svg": "<svg/>" });
  const state = (await call("GET", reviewer("api/state?screen=home"))).value;
  assert.deepEqual([state.role, state.revision, state.screens, state.comments], ["reviewer", 1, ["home"], []]);
  assert.equal(state.page, pageStamp({ role: "reviewer", hosted: true }));
  assert.equal("release" in state, false);
  assert.equal((await call("GET", owner("api/state"))).value.release, 1);

  const page = await call("GET", `/f/${keys.files}/home.html`);
  assert.match(page.words, /<h1>Home<\/h1>/);
  assert.match(page.words, /plumb-marks/, "the pointer is in the page");
  assert.match(page.headers.get("Content-Security-Policy"), /^sandbox allow-scripts allow-forms; frame-ancestors 'self'$/);
  const picture = await call("GET", `/f/${keys.files}/img/logo.svg`);
  assert.deepEqual([picture.words, picture.headers.get("Content-Type")], ["<svg/>", "image/svg+xml"]);

  const begun = await agent("POST", "upload", { number: 2, files: [{ path: "home.html", size: 3 }] });
  assert.equal((await agent("POST", `upload/${begun.value.upload}/done`)).status, 409, "a part is missing");
  assert.equal((await call("GET", reviewer("api/state"))).value.revision, 1);
  await release(2, { "about.html": "new" });
  assert.deepEqual((await call("GET", reviewer("api/state"))).value.screens, ["about"]);
  assert.equal((await call("GET", `/f/${keys.files}/home.html`)).status, 404);
  assert.equal([...site.storage.values.keys()].filter((key) => key.startsWith("part/")).length, 1, "nothing of the old one is left");
});

test("a file larger than one stored value comes back whole", async (t) => {
  const { site, live } = setUp(t);
  const video = new Uint8Array(HOSTED.part * 2 + 5).map((_, index) => index % 251);
  await live({ "home.html": home, "film.mp4": video, "empty.css": "" });
  const answer = await site.fetch(`/f/${keys.files}/film.mp4`);
  assert.deepEqual(new Uint8Array(await answer.arrayBuffer()), video);
  assert.equal((await site.fetch(`/f/${keys.files}/empty.css`)).status, 200);
});

test("an upload outside the limits is refused", async (t) => {
  const { agent } = setUp(t);
  await agent("POST", "end", { ends: NOW + DAY });
  const begin = (files) => agent("POST", "upload", { number: 1, files });
  assert.equal((await begin([{ path: "a.mp4", size: HOSTED.release + 1 }])).status, 413);
  assert.equal((await begin(Array.from({ length: HOSTED.files + 1 }, (_, n) => ({ path: `${n}.txt`, size: 1 })))).status, 413);
  for (const path of ["../a.html", "/a.html", "a\\b.html", ".git/config", "a//b", "", 7]) assert.equal((await begin([{ path, size: 1 }])).status, 400, String(path));
  assert.equal((await begin([{ path: "a.html", size: 1 }, { path: "a.html", size: 1 }])).status, 400);
  const { value } = await begin([{ path: "a.html", size: 2 }]);
  assert.equal((await agent("PUT", `upload/${value.upload}/0/0`, bytes("123"))).status, 400);
  assert.equal((await agent("PUT", `upload/${value.upload}/1/0`, bytes("12"))).status, 404);
});

test("a reviewer writes comments and can do nothing else", async (t) => {
  const { call, live } = setUp(t);
  await live();
  const made = await call("POST", reviewer("api/comments"), { ...written, via: "owner" });
  assert.deepEqual([made.status, made.value.via, made.value.seen], [201, "reviewer", { kind: "release", number: 1 }]);
  const { id } = made.value;
  assert.equal((await call("POST", reviewer(`api/comments/${id}/replies`), { author: "Ann", text: "Hm" })).status, 404);
  assert.equal((await call("POST", reviewer(`api/comments/${id}/resolve`), { resolved: true })).status, 404);
  assert.equal((await call("DELETE", reviewer(`api/comments/${id}`))).status, 404);
  assert.equal((await call("POST", reviewer("api/comments"), { ...written, screen: "secret" })).status, 404);

  assert.equal((await call("POST", owner(`api/comments/${id}/replies`), { author: "Sam", text: "Lighter now" })).value.replies[0].via, "owner");
  assert.equal((await call("POST", owner(`api/comments/${id}/resolve`), { resolved: true })).value.resolved, true);
  assert.equal((await call("GET", reviewer("api/state?screen=home"))).value.comments[0].resolved, true);
  assert.equal((await call("DELETE", owner(`api/comments/${id}`))).status, 204);
  assert.deepEqual((await call("GET", reviewer("api/state?screen=home"))).value.comments, []);
});

test("a comment's moment is kept, for the page and for the agent, and one that is not valid is refused", async (t) => {
  const { call, agent, live } = setUp(t);
  await live();
  const moment = { width: 390, height: 700, scrollbar: 0, dark: true, x: 0, y: 812, scrolled: [], animations: [], media: [], state: null };
  assert.deepEqual((await call("POST", reviewer("api/comments"), { ...written, moment })).value.moment, moment);
  assert.equal((await call("POST", reviewer("api/comments"), { ...written, moment: { ...moment, y: "812" } })).status, 400);
  assert.deepEqual((await call("GET", owner("api/state?screen=home"))).value.comments.map((one) => one.moment), [moment]);
  assert.deepEqual((await agent("GET", "comments?screen=home")).value.comments.map((one) => one.moment), [moment]);
});

test("a form on another site cannot post a comment", async (t) => {
  const { call, live } = setUp(t);
  await live();
  assert.equal((await call("POST", reviewer("api/comments"), written, { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await call("POST", reviewer("api/comments"), { ...written, text: "x".repeat(30_000) })).status, 413);
});

test("a reviewer's posts are limited, also when the object slept in between", async (t) => {
  const { site, call, live } = setUp(t);
  await live();
  for (let n = 0; n < 20; n += 1) {
    if (n === 10) site.sleep();
    assert.equal((await call("POST", reviewer("api/comments"), written)).status, 201);
  }
  site.sleep();
  assert.deepEqual((await call("POST", reviewer("api/comments"), written)).value, { error: "too-fast" });
  assert.equal((await call("POST", owner("api/comments"), written)).status, 201, "the host is not limited");
  mock.timers.tick(60_001);
  assert.equal((await call("POST", reviewer("api/comments"), written)).status, 201);
});

test("the agent brings comments up, reads them all and answers", async (t) => {
  const { call, agent, live } = setUp(t);
  await live();
  const mine = (await call("POST", owner("api/comments"), written)).value;
  const older = { ...mine, id: "c0000001", at: "2026-12-01T00:00:00.000Z" };
  const sent = await agent("POST", "comments", { screen: "home", comments: [older, { ...mine, text: "an old copy" }] });
  assert.equal(sent.status, 200, sent.words);
  assert.equal((await agent("POST", "comments", { screen: "home", comments: [{ id: "c1" }] })).status, 400);
  assert.deepEqual((await agent("GET", "state")).value.commented, ["home"]);
  assert.deepEqual((await agent("GET", "comments?screen=home")).value.comments.map(({ id, text }) => [id, text]), [["c0000001", "Too dark"], [mine.id, "Too dark"]]);
  assert.deepEqual((await agent("POST", `comments/${mine.id}/replies`, { text: "Done" })).value.replies.map(({ author, via }) => [author, via]), [["Plumb", "agent"]]);
  assert.equal((await agent("POST", `comments/${mine.id}/replies`, { text: "Mine", author: "Sam", via: "owner" })).value.replies[1].via, "owner");
  assert.equal((await agent("POST", `comments/${mine.id}/resolve`, { resolved: true })).value.resolved, true);
  assert.equal((await agent("DELETE", `comments/${mine.id}`)).status, 204);
  assert.equal((await agent("DELETE", `comments/${mine.id}`)).status, 404);
});

test("a comment the user writes on their own machine goes up as theirs", async (t) => {
  const { agent, live } = setUp(t);
  await live();
  const seen = { kind: "revision", number: 7 };
  const made = await agent("POST", "comments/add", { ...written, seen });
  assert.deepEqual([made.status, made.value.via, made.value.seen], [201, "owner", seen]);
  assert.equal((await agent("POST", "comments/add", { ...written, screen: "draft", seen })).status, 404);
});

test("at its end the design is deleted, the comments stay for the agent, and then go too", async (t) => {
  const { site, call, agent, live } = setUp(t);
  await live();
  await call("POST", reviewer("api/comments"), written);
  assert.equal(site.storage.alarm, NOW + 14 * DAY);
  // Late alarms happen: the end counts by the clock.
  mock.timers.tick(14 * DAY);
  assert.deepEqual((await call("GET", reviewer("api/state?screen=home"))).value, { role: "reviewer", ended: true });
  assert.equal((await call("GET", `/f/${keys.files}/home.html`)).status, 404);
  assert.equal((await call("POST", reviewer("api/comments"), written)).status, 404);

  await site.ring();
  assert.deepEqual([...site.storage.values.keys()].filter((key) => /^(part|got|upload)/.test(key)), []);
  assert.equal((await call("GET", owner())).status, 200, "the page is still there to say so");
  assert.equal((await agent("GET", "comments?screen=home")).value.comments.length, 1);
  assert.equal(site.storage.alarm, NOW + 28 * DAY);

  mock.timers.tick(14 * DAY);
  await site.ring();
  assert.equal(site.storage.values.size, 0);
  assert.deepEqual((await call("GET", owner("api/state"))).value, { role: "owner", ended: true });
  assert.equal((await agent("GET", "state")).value.phase, "empty");
});

test("moving the end keeps the design, and a late alarm then does no harm", async (t) => {
  const { site, call, agent, live } = setUp(t);
  await live();
  await agent("POST", "end", { ends: NOW + 30 * DAY });
  mock.timers.tick(14 * DAY);
  await site.ring();
  assert.equal((await call("GET", reviewer("api/state"))).value.revision, 1);
  assert.equal(site.storage.alarm, NOW + 30 * DAY);
  for (const ends of [NOW, NOW + 100 * DAY, "soon", null]) assert.equal((await agent("POST", "end", { ends })).status, 400, String(ends));
});
