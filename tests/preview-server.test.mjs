import assert from "node:assert/strict";
import { channel } from "node:diagnostics_channel";
import { once } from "node:events";
import fs, { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { Agent, request } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { injectPointer, pageStamp } from "../scripts/preview-page.mjs";
import { createPreview, localHosts } from "../scripts/preview-server.mjs";

const JSON_TYPE = "application/json";
const cleanup = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 };

let project;
let design;
let file;
let clock;
let preview;
let extra;
let o;
let r;

const start = (options = {}) => createPreview({ projectDir: project, root: "design", port: 0, now: () => clock, ...options });

beforeEach(async () => {
  project = mkdtempSync(join(tmpdir(), "plumb-preview-"));
  design = join(project, "design");
  file = join(design, "landing.html");
  mkdirSync(design);
  writeFileSync(file, "<p>first</p>");
  writeFileSync(join(project, "secret.txt"), "top secret");
  clock = 1_000_000;
  extra = [];
  preview = await start();
  o = `/o/${preview.ownerSecret}`;
  r = `/r/${preview.reviewerSecret}`;
});

afterEach(async () => {
  for (const one of [preview, ...extra]) await one.close();
  rmSync(project, cleanup);
});

// http.request sends the path as written; fetch would tidy ".." away before the server saw it.
function send(method, path, { body, type, host, port = preview.port, agent = false } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { ...(type && { "Content-Type": type }), ...(host && { Host: host }) };
    const outgoing = request({ host: "127.0.0.1", port, method, path, headers, agent }, (answer) => {
      const chunks = [];
      answer.on("data", (chunk) => chunks.push(chunk));
      answer.on("error", reject);
      answer.on("end", () => resolve({ status: answer.statusCode, headers: answer.headers, body: Buffer.concat(chunks).toString("utf8"), reused: outgoing.reusedSocket }));
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}
const get = (path) => send("GET", path);
const text = async (path) => (await get(path)).body;
const post = (path, body = {}) => send("POST", path, { body: JSON.stringify(body), type: JSON_TYPE });
const state = async (base, query = "") => JSON.parse(await text(`${base}/api/state${query}`));
const comment = (over = {}) => ({ screen: "landing", author: "Ana", text: "too small", pin: null, ...over });

function assertNotFound(answer, message) {
  assert.equal(answer.status, 404, message);
  assert.equal(answer.body, "", message);
}

// Puts a stand-in for a function of node:fs into the server's own import of it, for one test.
function replaceFs(t, name, stand) {
  t.mock.method(fs, name, stand);
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
}
const replaceOpen = (t, stand) => replaceFs(t, "createReadStream", stand);

// Every request the server receives during one test, as it sees them.
function watchRequests(t) {
  const received = [];
  const requests = channel("http.server.request.start");
  const note = ({ request: incoming }) => received.push(incoming);
  requests.subscribe(note);
  t.after(() => requests.unsubscribe(note));
  return received;
}

const rawGet = (path) => `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${preview.port}\r\n\r\n`;

function silentClient() {
  const socket = connect(preview.port, "127.0.0.1");
  socket.on("error", () => {});
  return socket.pause();
}

// The revision once it has stopped rising: a system may report the test's own first files late.
async function settled(server) {
  for (let quiet = server.revision; ; quiet = server.revision) {
    await sleep(500);
    if (server.revision === quiet) return quiet;
  }
}

async function until(check, what, limitMs = 5000) {
  const end = Date.now() + limitMs;
  while (!(await check())) {
    assert.ok(Date.now() < end, `timed out waiting for ${what}`);
    await sleep(25);
  }
}

test("the owner's link serves the working file and the reviewers' link the release", async () => {
  assertNotFound(await get(`${r}/raw/landing.html`), "nothing released yet");
  assert.equal(preview.release(), 1);
  writeFileSync(file, "<p>second</p>");
  assert.match(await text(`${o}/raw/landing.html`), /second/);
  assert.match(await text(`${r}/raw/landing.html`), /first/);
  const released = await post(`${o}/api/release`);
  assert.equal(released.status, 200);
  assert.deepEqual(JSON.parse(released.body), { release: 2 });
  assert.match(await text(`${r}/raw/landing.html`), /second/);
});

test("both links open the frame page, with a policy whose nonce is new each time", async () => {
  const policies = new Set();
  for (const base of [o, r, o]) {
    const page = await get(`${base}/`);
    assert.equal(page.status, 200);
    assert.equal(page.headers["content-type"], "text/html; charset=utf-8");
    assert.match(page.body, /^<!doctype html>/i);
    assert.match(page.headers["content-security-policy"], /^default-src 'none'; style-src 'nonce-[\w-]{22}'; .*; frame-ancestors 'none'$/);
    assert.equal(page.headers["x-frame-options"], "DENY");
    policies.add(page.headers["content-security-policy"]);
  }
  assert.equal(policies.size, 3);
  assert.equal(preview.ownerUrl, `http://127.0.0.1:${preview.port}${o}/`);
});

test("a wrong secret, a bare path and an owner route under the reviewers' link are 404", async () => {
  preview.release();
  const { id } = JSON.parse((await post(`${o}/api/comments`, comment())).body);
  const swapped = [`/o/${preview.reviewerSecret}/`, `/r/${preview.ownerSecret}/`];
  const wrong = [`/o/${"A".repeat(22)}/`, "/o/x/", "/o//", `${o}x/`, `${o.slice(0, -1)}/`];
  for (const path of ["/", "/raw/landing.html", "/api/state", "/x", o, `${o}/api`, `${o}/raw`, `${o}/raw/`, ...swapped, ...wrong]) {
    assertNotFound(await get(path), path);
  }
  for (const path of [`comments/${id}/resolve`, `comments/${id}/replies`, "release", `agent/replies/${id}`]) {
    assertNotFound(await post(`${r}/api/${path}`, { resolved: true, author: "Ana", text: "x" }), path);
  }
  assertNotFound(await send("DELETE", `${r}/api/comments/${id}`));
  assertNotFound(await send("OPTIONS", `${o}/api/comments`), "no cross-origin preflight is answered");
  assert.equal(preview.releaseNumber, 1);
  const [kept] = (await state(o, "?screen=landing")).comments;
  assert.equal(kept.resolved, false);
  assert.deepEqual(kept.replies, []);
});

test("the owner's link answers a local host name only, the reviewers' link any", async () => {
  preview.release();
  const body = JSON.stringify(comment());
  const { port } = preview;
  const publicHost = "abc.trycloudflare.com";
  const paths = ["/", "/raw/landing.html", "/api/state"];
  const foreign = [publicHost, `${publicHost}:${port}`, "127.0.0.1", `127.0.0.1:${port + 1}`, `localhost:${port}.evil.example`, `evil.example@localhost:${port}`];
  for (const host of foreign) {
    for (const path of paths) assertNotFound(await send("GET", o + path, { host }), `${host} ${path}`);
    assertNotFound(await send("POST", `${o}/api/comments`, { body, type: JSON_TYPE, host }), host);
    assertNotFound(await send("POST", `${o}/api/release`, { type: JSON_TYPE, host }), host);
  }
  assert.equal(preview.releaseNumber, 1);
  assert.deepEqual((await state(o, "?screen=landing")).comments, []);
  for (const path of paths) assert.equal((await send("GET", r + path, { host: publicHost })).status, 200, path);
  assert.equal((await send("POST", `${r}/api/comments`, { body, type: JSON_TYPE, host: publicHost })).status, 201);
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `LocalHost:${port}`, `[::1]:${port}`]) {
    for (const path of paths) assert.equal((await send("GET", o + path, { host })).status, 200, `${host} ${path}`);
  }
});

test("every raw answer is sandboxed away from the server's origin, and framed by the preview only", async () => {
  writeFileSync(join(design, "old.htm"), "<p>old</p>");
  writeFileSync(join(design, "drawing.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(join(design, "site.css"), "p{}");
  preview.release();
  for (const base of [o, r]) {
    for (const name of ["landing.html", "old.htm", "drawing.svg", "site.css"]) {
      const { status, headers } = await get(`${base}/raw/${name}`);
      assert.deepEqual([status, headers["content-security-policy"]], [200, "sandbox allow-scripts allow-forms; frame-ancestors 'self'"], name);
      assert.equal(headers["x-frame-options"], undefined, name);
    }
  }
});

test("a client that asks for a large file and does not take it costs no memory and is let go of", async (t) => {
  const size = 20 * 1024 * 1024;
  const content = Buffer.alloc(size, "plumb");
  writeFileSync(join(design, "film.mp4"), content);
  const streams = [];
  const open = fs.createReadStream;
  replaceOpen(t, (...args) => {
    streams.push(open(...args));
    return streams.at(-1);
  });
  const whole = await get(`${o}/raw/film.mp4`);
  assert.ok(whole.body === content.toString("utf8"), "the file arrives whole");

  const before = process.memoryUsage().arrayBuffers;
  const clients = Array.from({ length: 10 }, () => {
    const socket = connect(preview.port, "127.0.0.1");
    socket.on("error", () => {});
    socket.write(`GET ${o}/raw/film.mp4 HTTP/1.1\r\nHost: 127.0.0.1:${preview.port}\r\n\r\n`);
    return socket;
  });
  await sleep(500);
  const held = process.memoryUsage().arrayBuffers - before;
  for (const socket of clients) socket.destroy();
  // What a socket takes before it pushes back differs by system (about 3 MB each on Linux); a whole file each is 200 MB.
  assert.ok(held < (clients.length * size) / 4, `${held} bytes held for clients that read nothing`);
  assert.equal(streams.length, 11);
  await until(() => streams.every((stream) => stream.closed), "the files to be closed");
});

test("a file that cannot be opened is 404", async (t) => {
  writeFileSync(join(design, "site.css"), "p{}");
  const open = fs.createReadStream;
  replaceOpen(t, () => open(join(design, "gone.css")));
  assertNotFound(await get(`${o}/raw/site.css`));
});

test("clients that reset while a file is being opened leave the server running and the files closed", async (t) => {
  writeFileSync(join(design, "site.css"), "p{}");
  const received = watchRequests(t);
  const escaped = [];
  const note = (error) => escaped.push(error);
  process.on("unhandledRejection", note);
  t.after(() => process.off("unhandledRejection", note));
  const streams = [];
  const open = fs.createReadStream;
  const slowly = { ...fs, open: (...args) => setTimeout(() => fs.open(...args), 100) };
  replaceOpen(t, (path) => {
    streams.push(open(path, { fs: slowly }));
    return streams.at(-1);
  });
  for (let n = 1; n <= 50; n += 1) {
    const socket = silentClient();
    socket.write(rawGet(`${o}/raw/site.css`));
    await until(() => streams.length === n, "the file to be asked for");
    socket.resetAndDestroy();
  }
  await until(() => received.every((incoming) => incoming.socket.destroyed), "the resets to arrive");
  await until(() => streams.every((stream) => stream.closed), "the files to be closed");
  const after = await get(`${o}/raw/site.css`);
  assert.deepEqual([after.status, after.body], [200, "p{}"]);
  assert.deepEqual(escaped, [], "nothing that would have ended the process");
});

test("an error nobody foresaw is a 500 or a closed connection, one line on stderr, and never the end", async (t) => {
  writeFileSync(join(design, "site.css"), "p{}");
  const lines = [];
  t.mock.method(process.stderr, "write", (line) => lines.push(line));
  let stand = () => {
    throw new Error("first\nfault");
  };
  replaceOpen(t, (...args) => stand(...args));
  const answer = await get(`${o}/raw/site.css`);
  assert.deepEqual([answer.status, answer.body], [500, '{"error":"server"}']);
  assert.equal(answer.headers["cache-control"], "no-store");

  stand = () => {
    const stream = new Readable({ read() {} });
    stream.pipe = () => {
      throw new Error("second fault");
    };
    setImmediate(() => stream.emit("open"));
    return stream;
  };
  await assert.rejects(get(`${o}/raw/site.css`), { code: "ECONNRESET" }, "the headers were already on their way");
  assert.equal(lines.length, 2);
  for (const [at, fault] of ["first fault", "second fault"].entries()) assert.match(lines[at], new RegExp(`^plumb: [^\\n]*${fault}\\n$`));
  assert.equal((await get(`${o}/api/state`)).status, 200);
});

test("requests sent before the last was answered end the connection, and one page at most is held for it", async (t) => {
  writeFileSync(file, "x".repeat(5 * 1024 * 1024));
  const received = watchRequests(t);
  const read = t.mock.method(fs.promises, "readFile");
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  const page = rawGet(`${o}/raw/landing.html`);

  const atOnce = silentClient();
  atOnce.write(page.repeat(200));
  await until(() => received[0]?.socket.destroyed, "the connection to be closed");
  await sleep(200);
  assert.ok(read.mock.callCount() <= 1, `the page was read ${read.mock.callCount()} times`);
  atOnce.destroy();

  // One by one: the system may take the first answers off the server's hands, so count those it still holds.
  read.mock.resetCalls();
  let finished = 0;
  const finishes = channel("http.server.response.finish");
  const count = () => {
    finished += 1;
  };
  finishes.subscribe(count);
  t.after(() => finishes.unsubscribe(count));
  const later = silentClient();
  for (let n = 0; n < 30; n += 1) {
    later.write(page);
    await sleep(20);
    const held = read.mock.callCount() - finished;
    assert.ok(held <= 1, `${held} pages held for one connection`);
  }
  assert.ok(read.mock.callCount() >= 1);
  later.destroy();
});

test("a client that keeps its connection and asks one thing after another is served", async () => {
  const page = "x".repeat(3 * 1024 * 1024);
  const served = injectPointer(page).length;
  writeFileSync(file, page);
  writeFileSync(join(design, "site.css"), "p{}".repeat(100_000));
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  try {
    for (let n = 0; n < 25; n += 1) {
      const answers = [];
      for (const path of ["/raw/landing.html", "/raw/site.css", "/raw/none.css", "/api/state"]) answers.push(await send("GET", o + path, { agent }));
      answers.push(await send("POST", `${o}/api/comments`, { body: JSON.stringify(comment()), type: JSON_TYPE, agent }));
      assert.deepEqual(answers.map((answer) => answer.status), [200, 200, 404, 200, 201]);
      assert.equal(answers[0].body.length, served);
      assert.ok(answers.slice(1).every((answer) => answer.reused), "all on one connection");
    }
  } finally {
    agent.destroy();
  }
});

test("a page over 5 MB is 413", async () => {
  const limit = 5 * 1024 * 1024;
  writeFileSync(file, "x".repeat(limit));
  assert.equal((await get(`${o}/raw/landing.html`)).status, 200);
  writeFileSync(file, "x".repeat(limit + 1));
  const refused = await get(`${o}/raw/landing.html`);
  assert.deepEqual([refused.status, refused.body], [413, '{"error":"too-large"}']);
});

test("the server holds at most 128 connections", async () => {
  let closed = 0;
  const sockets = Array.from({ length: 140 }, () => {
    const socket = connect(preview.port, "127.0.0.1");
    socket.on("error", () => {});
    socket.on("close", () => {
      closed += 1;
    });
    return socket;
  });
  try {
    await until(() => closed >= 12, "the connections over the limit to be closed");
    await sleep(200);
    assert.equal(closed, 12);
  } finally {
    for (const socket of sockets) socket.destroy();
  }
  await until(() => closed === 140, "the rest to close");
  await until(async () => (await get(`${o}/api/state`).catch(() => null))?.status === 200, "an answer once there is room");
});

test("options that make no sense are refused with a plain message", async () => {
  const outside = mkdtempSync(join(tmpdir(), "plumb-outside-"));
  try {
    symlinkSync(outside, join(project, "elsewhere"), "junction");
    const refused = async (options, name, message) => {
      const label = JSON.stringify(options);
      const result = await start(options).then((server) => server.close(), (error) => error);
      assert.ok(result instanceof Error, `${label} was accepted`);
      assert.equal(result.name, name, label);
      assert.match(result.message, message, label);
    };
    for (const idleMs of ["12h", "1000", null]) await refused({ idleMs }, "TypeError", /^idleMs must be/);
    for (const idleMs of [0, -1, NaN, Infinity]) await refused({ idleMs }, "RangeError", /^idleMs must be/);
    for (const port of ["4400", 80.5, null, NaN]) await refused({ port }, "TypeError", /^port must be/);
    for (const port of [-1, 65536]) await refused({ port }, "RangeError", /^port must be/);
    for (const root of ["", undefined, null, 5]) await refused({ root }, "TypeError", /^root must be/);
    for (const root of ["..", "../..", outside, "elsewhere", "none", "secret.txt"]) await refused({ root }, "RangeError", /^root must be/);
  } finally {
    rmSync(outside, cleanup);
  }
  for (const root of [".", "./design", design]) extra.push(await start({ root }));
});

test("paths that leave the folder or name a dot file are 404", async () => {
  writeFileSync(join(design, ".env"), "top secret");
  mkdirSync(join(design, "sub"));
  mkdirSync(join(design, ".private"));
  writeFileSync(join(design, ".private", "a.txt"), "top secret");
  preview.release();
  const paths = [
    "../secret.txt", "%2e%2e%2fsecret.txt", "%2e%2e/secret.txt", "..%2fsecret.txt", "..%5csecret.txt", "..\\secret.txt",
    "%252e%252e%252fsecret.txt", "sub/../../secret.txt", "sub/../landing.html", "./landing.html", "/landing.html", "sub//x",
    ".env", "%2eenv", "ENV~1", ".private/a.txt", "landing.html%00.txt", "landing.html::$DATA", "C:/Windows/win.ini",
    encodeURIComponent(join(project, "secret.txt")), "%", "%ff", "sub", "sub/",
  ];
  for (const base of [o, r]) for (const path of paths) assertNotFound(await get(`${base}/raw/${path}`), path);
  assertNotFound(await get(`http://127.0.0.1${o}/raw/landing.html`), "an absolute request target");
  assert.equal((await get(`${o}/raw/landing.html?v=2`)).status, 200);
});

test("a folder link that points outside, or at a dot folder, is 404 and is not released", async () => {
  const outside = join(project, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "page.html"), "top secret");
  mkdirSync(join(design, ".private"));
  writeFileSync(join(design, ".private", "page.html"), "top secret");
  symlinkSync(outside, join(design, "out"), "junction");
  symlinkSync(join(design, ".private"), join(design, "notes"), "junction");
  symlinkSync(design, join(design, "loop"), "junction");
  mkdirSync(join(design, "sub"));
  writeFileSync(join(design, "sub", "a.css"), "p{}");
  symlinkSync(join(design, "sub"), join(design, "sub", "again"), "junction");
  symlinkSync(join(design, "sub"), join(design, "alias"), "junction");
  preview.release();
  for (const base of [o, r]) for (const name of ["out", "notes"]) assertNotFound(await get(`${base}/raw/${name}/page.html`), name);
  const released = join(project, ".plumb", "released", "1");
  assert.deepEqual(readdirSync(released).sort(), ["alias", "landing.html", "sub"]);
  assert.deepEqual(readdirSync(join(released, "sub")), ["a.css"], "a folder linked into itself is not followed");
  for (const base of [o, r]) assert.equal(await text(`${base}/raw/alias/a.css`), "p{}", "a link that stays inside is served");
});

test("a file link that points outside is 404 and is not a screen", async (t) => {
  try {
    symlinkSync(join(project, "secret.txt"), join(design, "linked.html"), "file");
  } catch (error) {
    if (error.code !== "EPERM") throw error;
    return t.skip("this account may not create file links");
  }
  assertNotFound(await get(`${o}/raw/linked.html`));
  assert.deepEqual((await state(o)).screens, ["landing"]);
});

test("a comment posted by a reviewer is stored as via reviewer whatever the body says", async () => {
  preview.release();
  const seen = { kind: "revision", number: 99 };
  const answer = await post(`${r}/api/comments`, comment({ via: "owner", seen, id: "mine", resolved: true }));
  assert.equal(answer.status, 201);
  const created = JSON.parse(answer.body);
  assert.equal(created.via, "reviewer");
  assert.deepEqual(created.seen, { kind: "release", number: 1 });
  assert.notEqual(created.id, "mine");
  assert.equal(created.resolved, false);
  const reply = await post(`${o}/api/comments/${created.id}/replies`, { author: "Ana", text: "still", via: "agent" });
  assert.equal(reply.status, 201);
  const stored = JSON.parse(readFileSync(join(project, ".plumb", "comments", "landing.json"), "utf8")).comments;
  assert.deepEqual([stored.length, stored[0].via, stored[0].replies[0].via], [1, "reviewer", "owner"]);
});

test("a reviewer's comment records the release, an owner's the revision", async () => {
  preview.release();
  preview.release();
  const theirs = JSON.parse((await post(`${r}/api/comments`, comment())).body);
  assert.deepEqual(theirs.seen, { kind: "release", number: 2 });
  const before = preview.revision;
  const mine = JSON.parse((await post(`${o}/api/comments`, comment())).body);
  assert.equal(mine.via, "owner");
  assert.equal(mine.seen.kind, "revision");
  assert.ok(mine.seen.number >= before && mine.seen.number <= preview.revision);
});

test("the owner resolves, deletes and answers as the agent", async () => {
  const { id } = JSON.parse((await post(`${o}/api/comments`, comment())).body);
  const answered = await post(`${o}/api/agent/replies/${id}`, { text: "done", author: "Someone", via: "owner" });
  assert.equal(answered.status, 201);
  const [reply] = JSON.parse(answered.body).replies;
  assert.deepEqual([reply.author, reply.via, reply.text], ["Plumb", "agent", "done"]);
  const resolved = await post(`${o}/api/comments/${id}/resolve`, { resolved: true });
  assert.equal(resolved.status, 200);
  assert.equal(JSON.parse(resolved.body).resolved, true);
  assert.equal((await post(`${o}/api/comments/${id}/resolve`, { resolved: "yes" })).status, 400);
  const removed = await send("DELETE", `${o}/api/comments/${id}`);
  assert.deepEqual([removed.status, removed.body], [204, ""]);
  assertNotFound(await send("DELETE", `${o}/api/comments/${id}`));
  assertNotFound(await post(`${o}/api/comments/${id}/replies`, { author: "Ana", text: "x" }));
});

test("a body that is not JSON is 400, not application/json is 415, over 24 KB is 413, and the server still answers", async () => {
  const path = `${o}/api/comments`;
  const send4xx = async (body, type, status, error) => {
    const answer = await send("POST", path, { body, type });
    assert.equal(answer.status, status);
    assert.deepEqual(JSON.parse(answer.body), { error });
  };
  for (const body of ["{", "", "null", "[]", '"text"', "7", '{"pin":5}']) await send4xx(body, JSON_TYPE, 400, "invalid");
  await send4xx(JSON.stringify(comment()), "text/plain", 415, "unsupported-type");
  await send4xx(JSON.stringify(comment()), undefined, 415, "unsupported-type");
  const padded = (size) => JSON.stringify(comment()).padEnd(size, " ");
  await send4xx(padded(24 * 1024 + 1), JSON_TYPE, 413, "too-large");
  await send4xx(padded(1024 * 1024), JSON_TYPE, 413, "too-large");
  assert.equal((await send("POST", path, { body: padded(24 * 1024), type: `${JSON_TYPE}; charset=utf-8` })).status, 201);
  assert.equal((await state(o, "?screen=landing")).comments.length, 1);
});

test("a sender still sending when it is refused always reads the answer", async () => {
  const body = "x".repeat(1024 * 1024);
  for (const [type, status] of [[JSON_TYPE, 413], ["text/plain", 415]]) {
    for (let n = 0; n < 30; n += 1) assert.equal((await send("POST", `${o}/api/comments`, { body, type })).status, status);
  }
});

test("a refused sender that never finishes gets the answer and is then cut off", { timeout: 10_000 }, async () => {
  const socket = connect(preview.port, "127.0.0.1");
  socket.on("error", () => {});
  let answer = "";
  socket.setEncoding("latin1").on("data", (chunk) => (answer += chunk));
  const closed = once(socket, "close");
  socket.write(`POST ${o}/api/comments HTTP/1.1\r\nHost: 127.0.0.1:${preview.port}\r\nContent-Type: ${JSON_TYPE}\r\nContent-Length: 1000000\r\n\r\n`);
  socket.write("x".repeat(30_000));
  await closed;
  assert.match(answer, /^HTTP\/1\.1 413 [\s\S]*\r\nConnection: close\r\n[\s\S]*\{"error":"too-large"\}$/);
});

test("a refused sender that keeps sending is cut off after about 1 MB, long before the wait is over", { timeout: 10_000 }, async () => {
  const received = [];
  const requests = channel("http.server.request.start");
  const note = ({ request: incoming }) => received.push(incoming);
  requests.subscribe(note);
  try {
    // One refused for its size, and one that never had the secret.
    for (const [path, status] of [[`${o}/api/comments`, 413], ["/o/guess/api/comments", 404]]) {
      const socket = connect(preview.port, "127.0.0.1");
      socket.on("error", () => {});
      socket.resume();
      const began = Date.now();
      let open = true;
      const closed = new Promise((done) => socket.once("close", () => done((open = false))));
      socket.write(`POST ${path} HTTP/1.1\r\nHost: 127.0.0.1:${preview.port}\r\nContent-Type: ${JSON_TYPE}\r\nContent-Length: 1000000000\r\n\r\n`);
      const chunk = "x".repeat(64 * 1024);
      const send = () => {
        if (open) socket.write(chunk, () => setImmediate(send));
      };
      send();
      await closed;
      const incoming = received.at(-1);
      const taken = incoming.socket.bytesRead;
      assert.ok(Date.now() - began < 1500, `${status}: cut off after ${Date.now() - began} ms`);
      assert.ok(taken > 1024 * 1024 && taken < 1.5 * 1024 * 1024, `${status}: ${taken} bytes were read`);
      assert.ok(incoming.listenerCount("data") <= 1, `${status}: the refused body is still being collected`);
    }
  } finally {
    requests.unsubscribe(note);
  }
});

test("a sender that hangs up halfway through a body stores nothing and leaves the server running", async () => {
  // A whole comment, but fewer bytes than announced: taking the hang-up for the end would store it.
  const body = JSON.stringify(comment());
  const received = [];
  const requests = channel("http.server.request.start");
  const note = ({ request: incoming }) => received.push(incoming);
  requests.subscribe(note);
  try {
    const socket = connect(preview.port, "127.0.0.1");
    socket.write(
      `POST ${o}/api/comments HTTP/1.1\r\nHost: 127.0.0.1:${preview.port}\r\nContent-Type: ${JSON_TYPE}\r\n` +
        `Content-Length: ${body.length + 10}\r\nExpect: 100-continue\r\n\r\n`,
    );
    const [first] = await once(socket, "data");
    assert.match(first.toString(), /^HTTP\/1\.1 100 /);
    let taken = 0;
    received[0].on("data", (chunk) => {
      taken += chunk.length;
    });
    socket.write(body);
    await until(() => taken === body.length, "the server to read what was sent");
    socket.destroy();
    await until(() => received[0].closed, "the server to notice");
    assert.equal(received[0].errored?.code, "ECONNRESET");
  } finally {
    requests.unsubscribe(note);
  }
  const after = await get(`${o}/api/state?screen=landing`);
  assert.equal(after.status, 200);
  assert.deepEqual(JSON.parse(after.body).comments, []);
});

test("a full comment is 409 and a screen the link does not serve is 404", async () => {
  const { id } = JSON.parse((await post(`${o}/api/comments`, comment())).body);
  for (let n = 0; n < 50; n += 1) assert.equal((await post(`${o}/api/agent/replies/${id}`, { text: "x" })).status, 201);
  const full = await post(`${o}/api/agent/replies/${id}`, { text: "x" });
  assert.equal(full.status, 409);
  assert.deepEqual(JSON.parse(full.body), { error: "full" });
  for (const screen of ["nope", "../landing", ""]) assertNotFound(await post(`${o}/api/comments`, comment({ screen })), screen);
  for (const screen of [5, null, ["landing"]]) assert.equal((await post(`${o}/api/comments`, comment({ screen }))).status, 400, String(screen));
  assertNotFound(await post(`${r}/api/comments`, comment()), "nothing is released yet");
  assert.deepEqual(readdirSync(join(project, ".plumb", "comments")), ["landing.json"]);
});

test("the 21st reviewer post within a minute is 429; an owner post is not counted", async () => {
  preview.release();
  for (let n = 0; n < 20; n += 1) assert.equal((await post(`${r}/api/comments`, comment())).status, 201);
  const refused = await post(`${r}/api/comments`, comment());
  assert.equal(refused.status, 429);
  assert.deepEqual(JSON.parse(refused.body), { error: "too-fast" });
  assert.equal((await post(`${o}/api/comments`, comment())).status, 201);
  clock += 59_999;
  assert.equal((await post(`${r}/api/comments`, comment())).status, 429);
  clock += 1;
  assert.equal((await post(`${r}/api/comments`, comment())).status, 201);
});

test("state lists the screens, the comments of the asked screen and the revision", async () => {
  writeFileSync(join(design, "about.html"), "<p>about</p>");
  writeFileSync(join(design, "site.css"), "p{}");
  mkdirSync(join(design, "folder.html"));
  await post(`${o}/api/comments`, comment({ text: "on landing" }));
  await post(`${o}/api/comments`, comment({ screen: "about", text: "on about" }));
  const mine = await state(o, "?screen=landing");
  assert.deepEqual(Object.keys(mine).sort(), ["comments", "page", "release", "releases", "revision", "role", "run", "screens", "share"]);
  assert.deepEqual([mine.role, mine.release, mine.share], ["owner", 0, null]);
  assert.ok(Number.isInteger(mine.revision) && mine.revision <= preview.revision);
  assert.deepEqual(mine.screens, ["about", "landing"]);
  assert.deepEqual(mine.comments.map((entry) => entry.text), ["on landing"]);
  assert.deepEqual(await state(r, "?screen=landing"), { role: "reviewer", page: pageStamp({ role: "reviewer" }), run: mine.run, revision: 0, screens: [], comments: [] });

  preview.release();
  writeFileSync(join(design, "draft.html"), "<p>draft</p>");
  await post(`${o}/api/comments`, comment({ screen: "draft" }));
  const theirs = await state(r, "?screen=about");
  assert.deepEqual([theirs.role, theirs.revision, theirs.screens], ["reviewer", 1, ["about", "landing"]]);
  assert.deepEqual(theirs.comments.map((entry) => entry.text), ["on about"]);
  assert.deepEqual((await state(r, "?screen=draft")).comments, [], "an unreleased screen stays the owner's");
  for (const query of ["", "?screen=", "?screen=..%2f..%2fsecret", "?screen=%"]) assert.deepEqual((await state(o, query)).comments, [], query);
});

test("a change to the design raises the revision; reading it and commenting on it do not", async () => {
  const quiet = await settled(preview);
  for (let n = 0; n < 5; n += 1) await get(`${o}/raw/landing.html`);
  await post(`${o}/api/comments`, comment());
  assert.equal(await settled(preview), quiet);
  writeFileSync(file, "<p>second</p>");
  await until(async () => (await state(o)).revision > quiet, "a new revision");
  assert.equal((await state(r)).revision, 0, "reviewers hear of releases only");
});

test("a file that was replaced by another raises the revision, and so does a write to it afterwards", async () => {
  const beside = join(project, "new.html");
  for (const round of [1, 2]) {
    const before = await settled(preview);
    writeFileSync(beside, `<p>replaced ${round}</p>`);
    renameSync(beside, file);
    await until(() => preview.revision > before, "the replaced file");
    const replaced = await settled(preview);
    writeFileSync(file, `<p>written in place, round ${round}</p>`);
    await until(() => preview.revision > replaced, "the write in place");
  }
});

test("each change has the folder watched afresh, and a report without a change counts for nothing", async (t) => {
  // Its watcher sees the same folder.
  await preview.close();
  const watchers = [];
  replaceFs(t, "watch", (_folder, _options, seen) => {
    const watcher = { seen, closed: false, on: () => {}, close: () => (watcher.closed = true) };
    watchers.push(watcher);
    return watcher;
  });
  const server = await start();
  extra.push(server);
  const report = () => watchers.at(-1).seen("change", "landing.html");
  const closed = () => watchers.map((watcher) => watcher.closed);

  report();
  await sleep(300);
  assert.deepEqual([server.revision, closed()], [1, [false]], "nothing has changed");
  writeFileSync(file, "<p>second</p>");
  report();
  await until(() => server.revision === 2, "the change");
  assert.deepEqual(closed(), [true, false]);
  report();
  await sleep(300);
  assert.deepEqual([server.revision, closed()], [2, [true, false]], "the same change told again");

  rmSync(design, cleanup);
  report();
  await until(() => server.revision > 2, "the folder's end");
  assert.equal((await send("GET", `/o/${server.ownerSecret}/api/state`, { port: server.port })).status, 200);
});

test("a comment does not raise the revision when the design folder is the project folder", async () => {
  // Windows may report a subfolder as changed when it is first listed, so this project has none.
  rmSync(design, cleanup);
  writeFileSync(join(project, "index.html"), "<p>index</p>");
  const whole = await start({ root: project });
  extra.push(whole);
  const quiet = await settled(whole);
  const body = JSON.stringify(comment({ screen: "index" }));
  assert.equal((await send("POST", `/o/${whole.ownerSecret}/api/comments`, { body, type: JSON_TYPE, port: whole.port })).status, 201);
  assert.equal(whole.release(), 1);
  assert.equal(await settled(whole), quiet);
  assert.deepEqual(readdirSync(join(project, ".plumb", "released", "1")).sort(), ["index.html", "secret.txt"]);
});

test("a deleted screen is 404 and leaves the screen list; the others still serve", async () => {
  writeFileSync(join(design, "about.html"), "<p>about</p>");
  assert.deepEqual((await state(o)).screens, ["about", "landing"]);
  rmSync(file);
  assertNotFound(await get(`${o}/raw/landing.html`));
  assert.deepEqual((await state(o)).screens, ["about"]);
  writeFileSync(join(design, "about.html"), "<p>abo");
  assert.match(await text(`${o}/raw/about.html`), /<p>abo/, "a half written file is served as it is");
});

test("a removed design folder is 404, and is served and watched again once it is back", async () => {
  preview.release();
  rmSync(design, cleanup);
  assertNotFound(await get(`${o}/raw/landing.html`));
  assert.deepEqual((await state(o)).screens, []);
  assertNotFound(await post(`${o}/api/release`));
  assert.equal(preview.releaseNumber, 1);
  assert.match(await text(`${r}/raw/landing.html`), /first/, "the release outlives the folder");
  const gone = preview.revision;
  mkdirSync(design);
  writeFileSync(file, "<p>back</p>");
  assert.match(await text(`${o}/raw/landing.html`), /back/);
  await until(async () => (await state(o)).revision > gone, "the folder's return");
  const back = await settled(preview);
  writeFileSync(file, "<p>again</p>");
  await until(async () => (await state(o)).revision > back, "a change after the return");
});

test("only the newest 10 releases are kept, and a new server carries on from them", async () => {
  for (let n = 1; n <= 12; n += 1) assert.equal(preview.release(), n);
  const kept = readdirSync(join(project, ".plumb", "released")).map(Number).sort((a, b) => a - b);
  assert.deepEqual(kept, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const next = await start();
  extra.push(next);
  assert.equal(next.releaseNumber, 12);
  assert.notEqual(next.ownerSecret, preview.ownerSecret);
  assert.equal((await send("GET", `/r/${next.reviewerSecret}/raw/landing.html`, { port: next.port })).status, 200);
  assert.equal(next.release(), 13);
});

test("only a real folder counts as a release, and nothing outside it is served", async () => {
  const released = join(project, ".plumb", "released");
  const outside = join(project, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "page.html"), "top secret");
  mkdirSync(join(released, "5"), { recursive: true });
  writeFileSync(join(released, "5", "own.html"), "<p>own</p>");
  symlinkSync(outside, join(released, "5", "out"), "junction");
  symlinkSync(outside, join(released, "7"), "junction");
  writeFileSync(join(released, "8"), "a file");
  const server = await start();
  extra.push(server);
  const theirs = (path) => send("GET", `/r/${server.reviewerSecret}/${path}`, { port: server.port });
  assert.equal(server.releaseNumber, 5);
  assert.equal((await theirs("raw/own.html")).status, 200);
  for (const path of ["raw/page.html", "raw/out/page.html"]) assertNotFound(await theirs(path), path);

  assert.equal(server.release(), 6);
  assert.equal(server.release(), 9, "names that are taken are passed over");
  assert.deepEqual(readdirSync(outside), ["page.html"], "nothing was written through the link");

  // Swapped while the server runs.
  rmSync(join(released, "9"), cleanup);
  symlinkSync(outside, join(released, "9"), "junction");
  assertNotFound(await theirs("raw/page.html"));
  assert.deepEqual(JSON.parse((await theirs("api/state")).body).screens, []);
});

test("a link in the place of the folder of releases is neither read nor written", async () => {
  const released = join(project, ".plumb", "released");
  const outside = join(project, "outside");
  mkdirSync(join(outside, "7"), { recursive: true });
  writeFileSync(join(outside, "7", "page.html"), "top secret");
  symlinkSync(outside, released, "junction");
  const server = await start();
  extra.push(server);
  assert.equal(server.releaseNumber, 0);
  assertNotFound(await send("GET", `/r/${server.reviewerSecret}/raw/page.html`, { port: server.port }));
  const refused = await post(`${o}/api/release`);
  assert.deepEqual([refused.status, refused.body], [409, '{"error":"linked"}']);
  assert.deepEqual(readdirSync(outside), ["7"]);
});

test("a release appears whole or not at all, and what a killed server left is cleared", async (t) => {
  const released = join(project, ".plumb", "released");
  mkdirSync(join(released, "unfinished-abc"), { recursive: true });
  writeFileSync(join(released, "unfinished-abc", "half.html"), "<p>ha");
  const server = await start();
  extra.push(server);
  assert.equal(server.releaseNumber, 0, "a copy that was cut off is no release");

  writeFileSync(join(design, "other.html"), "<p>other</p>");
  const copy = fs.copyFileSync;
  const during = [];
  let fail = true;
  replaceFs(t, "copyFileSync", (...args) => {
    during.push(existsSync(join(released, "1")));
    if (fail && during.length === 2) throw new Error("the disk is full");
    return copy(...args);
  });
  assert.throws(() => server.release(), /the disk is full/);
  assert.deepEqual([server.releaseNumber, readdirSync(released)], [0, []]);
  fail = false;
  assert.equal(server.release(), 1);
  assert.deepEqual(during, [false, false, false, false], "no release to be seen while it is copied");
  assert.deepEqual(readdirSync(released), ["1"]);
  assert.deepEqual(readdirSync(join(released, "1")).sort(), ["landing.html", "other.html"]);
});

test("raw files carry their type and may be read from a frame without an origin; the API may not", async () => {
  mkdirSync(join(design, "assets"));
  const types = {
    "assets/site.css": "text/css; charset=utf-8",
    "assets/app.js": "text/javascript; charset=utf-8",
    "assets/a b.svg": "image/svg+xml",
    "assets/font.woff2": "font/woff2",
    "assets/blob.xyz": "application/octet-stream",
    "landing.html": "text/html; charset=utf-8",
  };
  const bytes = Buffer.from([0, 255, 128, 10]).toString("latin1");
  for (const [name, type] of Object.entries(types)) {
    writeFileSync(join(design, name), name.endsWith(".xyz") ? bytes : "x");
    const answer = await get(`${o}/raw/${encodeURI(name)}`);
    assert.deepEqual([answer.status, answer.headers["content-type"]], [200, type], name);
    assert.equal(answer.headers["access-control-allow-origin"], "*", name);
  }
  assert.equal((await get(`${o}/api/state`)).headers["access-control-allow-origin"], undefined);
  assert.equal((await get(`${o}/`)).headers["access-control-allow-origin"], undefined);
});

test("every answer carries no-store, nosniff and no-referrer", async () => {
  const path = `${o}/api/comments`;
  const created = await post(path, comment());
  const { id } = JSON.parse(created.body);
  const answers = [
    created,
    await get(`${o}/`),
    await get(`${o}/raw/landing.html`),
    await get(`${o}/raw/none.html`),
    await get(`${o}/api/state`),
    await get("/"),
    await send("POST", path, { body: "{", type: JSON_TYPE }),
    await send("POST", path, { body: "{}", type: "text/plain" }),
    await send("POST", path, { body: "x".repeat(30_000), type: JSON_TYPE }),
    await send("DELETE", `${path}/${id}`),
  ];
  assert.deepEqual(answers.map((answer) => answer.status), [201, 200, 200, 404, 200, 404, 400, 415, 413, 204]);
  for (const { status, headers } of answers) {
    assert.equal(headers["cache-control"], "no-store", String(status));
    assert.equal(headers["x-content-type-options"], "nosniff", String(status));
    assert.equal(headers["referrer-policy"], "no-referrer", String(status));
  }
});

test("the idle callback fires after idleMs without a request", async () => {
  const idle = await start({ idleMs: 40 });
  extra.push(idle);
  let calls = 0;
  idle.onIdle(() => {
    calls += 1;
  });
  await sleep(120);
  assert.equal(calls, 0, "the clock has not moved");
  clock += 39;
  assert.equal((await send("GET", `/o/${idle.ownerSecret}/api/state`, { port: idle.port })).status, 200);
  clock += 39;
  assertNotFound(await send("GET", "/o/guess/api/state", { port: idle.port }));
  await sleep(120);
  assert.equal(calls, 0, "a request with a link's secret starts the wait again");
  clock += 1;
  await until(() => calls > 0, "the idle callback");
  await sleep(120);
  assert.equal(calls, 1);
});

test("only the owner can ask the server to stop, and the answer goes out before the callback", async () => {
  let calls = 0;
  preview.onStop(() => {
    calls += 1;
  });
  assertNotFound(await post(`${r}/api/stop`));
  assertNotFound(await send("POST", `${o}/api/stop`, { body: "{}", type: JSON_TYPE, host: "evil.example" }));
  assert.equal((await send("POST", `${o}/api/stop`, { body: "{}", type: "text/plain" })).status, 415);
  assert.equal(calls, 0);
  assert.equal((await post(`${o}/api/stop`)).status, 200);
  await until(() => calls > 0, "the stop callback");
  assert.equal(calls, 1);
});

test("on port 80 the owner's link is also known by the host name alone, as clients send it", () => {
  assert.deepEqual(localHosts(80), ["127.0.0.1:80", "127.0.0.1", "localhost:80", "localhost", "[::1]:80", "[::1]"]);
  assert.deepEqual(localHosts(4400), ["127.0.0.1:4400", "localhost:4400", "[::1]:4400"]);
});

test("the server listens on 127.0.0.1 only", () => assert.equal(preview.address, "127.0.0.1"));

test("a taken port gives another one", async () => {
  const second = await start({ port: preview.port });
  extra.push(second);
  assert.notEqual(second.port, preview.port);
  assert.equal((await send("GET", `/o/${second.ownerSecret}/`, { port: second.port })).status, 200);
});

test("closing twice is fine and leaves nothing listening", async () => {
  await preview.close();
  await preview.close();
  await assert.rejects(get(`${o}/`), { code: "ECONNREFUSED" });
  assert.ok(existsSync(join(project, ".plumb", ".gitignore")));
});

const MOMENT = { width: 390, height: 700, scrollbar: 0, dark: true, x: 0, y: 812, scrolled: [], animations: [], media: [], state: null };

test("a comment's moment is kept for both roles, and one that is not valid is refused", async () => {
  preview.release();
  for (const base of [o, r]) {
    const written = await post(`${base}/api/comments`, comment({ moment: MOMENT }));
    assert.equal(written.status, 201);
    assert.deepEqual(JSON.parse(written.body).moment, MOMENT);
    assert.equal((await post(`${base}/api/comments`, comment({ moment: { ...MOMENT, y: "812" } }))).status, 400);
  }
  assert.deepEqual((await state(o, "?screen=landing")).comments.map(({ moment }) => moment), [MOMENT, MOMENT]);
});

test("the owner can open an older release, and nobody else can", async () => {
  preview.release();
  writeFileSync(file, "<p>second</p>");
  preview.release();
  const first = await get(`${o}/released/1/raw/landing.html`);
  assert.equal(first.status, 200);
  assert.equal(first.body, injectPointer("<p>first</p>"));
  assert.match(first.headers["content-security-policy"], /^sandbox allow-scripts allow-forms; frame-ancestors 'self'$/);
  assert.equal(await text(`${o}/released/2/raw/landing.html`), injectPointer("<p>second</p>"));
  assertNotFound(await get(`${r}/released/1/raw/landing.html`), "a reviewer sees the last release only");
  mkdirSync(join(project, ".plumb", "released", "unfinished-x"));
  writeFileSync(join(project, ".plumb", "released", "unfinished-x", "landing.html"), "half");
  for (const path of ["3/raw/landing.html", "0/raw/landing.html", "01/raw/landing.html", "unfinished-x/raw/landing.html", "../raw/landing.html", "1/raw/../2/landing.html", "1/raw/..%2f2%2flanding.html", "1/landing.html", "1/raw/", "1/"]) {
    assertNotFound(await get(`${o}/released/${path}`), path);
  }
});

test("a link in the place of a release is not opened", async () => {
  preview.release();
  mkdirSync(join(project, "elsewhere"));
  writeFileSync(join(project, "elsewhere", "landing.html"), "not a release");
  symlinkSync(join(project, "elsewhere"), join(project, ".plumb", "released", "7"), "junction");
  assertNotFound(await get(`${o}/released/7/raw/landing.html`));
  assert.deepEqual((await state(o, "?screen=landing")).releases, [1]);
});

test("the owner's state names the releases that have the screen, the reviewers' does not", async () => {
  assert.deepEqual((await state(o, "?screen=landing")).releases, []);
  preview.release();
  writeFileSync(join(design, "about.html"), "<p>about</p>");
  preview.release();
  assert.deepEqual((await state(o, "?screen=landing")).releases, [2, 1]);
  assert.deepEqual((await state(o, "?screen=about")).releases, [2]);
  assert.deepEqual((await state(o, "?screen=..%2fsecret")).releases, []);
  assert.equal("releases" in (await state(r, "?screen=landing")), false);
});

test("a screen that only an older release has still gives the owner its comments", async () => {
  await post(`${o}/api/comments`, comment());
  preview.release();
  rmSync(file);
  writeFileSync(join(design, "about.html"), "<p>about</p>");
  const { screens, comments, releases } = await state(o, "?screen=landing");
  assert.deepEqual([screens, comments.length, releases], [["about"], 1, [1]]);
  preview.release();
  assert.deepEqual((await state(r, "?screen=landing")).comments, [], "a reviewer has the last release only");
});

test("a comment the owner writes on an older release says so, a reviewer's always names the last one", async () => {
  preview.release();
  preview.release();
  const seen = async (base, over) => JSON.parse((await post(`${base}/api/comments`, comment(over))).body).seen;
  assert.deepEqual(await seen(o, { release: 1 }), { kind: "release", number: 1 });
  assert.equal((await seen(o, {})).kind, "revision");
  assert.deepEqual(await seen(r, { release: 1 }), { kind: "release", number: 2 });
  for (const release of [3, 0, "1", {}, { toString: null }]) assert.equal((await post(`${o}/api/comments`, comment({ release }))).status, 400, JSON.stringify(release));
});
