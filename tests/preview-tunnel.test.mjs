import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { createPreview } from "../scripts/preview-server.mjs";
import { createShare, findTunnel, startTunnel, TunnelError, tunnelArgs, validEmail } from "../scripts/preview-tunnel.mjs";

const fake = fileURLToPath(new URL("./fixtures/fake-tunnel.mjs", import.meta.url));
const HOUR = 3600e3;
const ADDRESS = "https://quiet-river-fake.trycloudflare.com";

const viaFake = (options) => startTunnel({ ...options, command: process.execPath, prefixArgs: [fake] });
const rejectsAs = (promise, code) => assert.rejects(promise, (error) => error instanceof TunnelError && error.code === code);
const exited = (child) => (child.exitCode !== null || child.signalCode !== null ? null : once(child, "exit"));

// A tunnel that is only a record of what was asked of it.
function stubTunnel() {
  const stub = { calls: [], stopped: 0 };
  stub.tunnel = async (options) => {
    stub.calls.push(options);
    return { url: ADDRESS, stop: () => (stub.stopped += 1) };
  };
  return stub;
}

// Records every child started during one test, and ends any the test left behind.
function watchChildren(t) {
  const started = [];
  const spawn = childProcess.spawn;
  t.mock.method(childProcess, "spawn", (command, args, options) => {
    const child = spawn(command, args, options);
    started.push({ command, args, options, child });
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => {
    for (const { child } of started) child.kill();
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  return started;
}

let project;
let preview;
let stub;
let clock;

beforeEach(async () => {
  project = mkdtempSync(join(tmpdir(), "plumb-tunnel-"));
  mkdirSync(join(project, "design"));
  writeFileSync(join(project, "design", "landing.html"), "<p>first</p>");
  clock = 1_000_000;
  stub = stubTunnel();
  preview = await createPreview({ projectDir: project, root: "design", port: 0, now: () => clock, tunnel: (options) => stub.tunnel(options) });
});

afterEach(async () => {
  await preview.close();
  rmSync(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function send(method, path, body) {
  return new Promise((resolve, reject) => {
    const headers = method === "POST" ? { "Content-Type": "application/json" } : {};
    const outgoing = request({ host: "127.0.0.1", port: preview.port, method, path, headers, agent: false }, (answer) => {
      const chunks = [];
      answer.on("data", (chunk) => chunks.push(chunk));
      answer.on("end", () => resolve({ status: answer.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}
const owner = (path) => `/o/${preview.ownerSecret}/${path}`;
const post = async (path, body = {}) => {
  const answer = await send("POST", owner(path), JSON.stringify(body));
  return [answer.status, answer.body && JSON.parse(answer.body)];
};
const shareState = async () => JSON.parse((await send("GET", owner("api/state"))).body).share;

test("the address is read from the program's output", async (t) => {
  const children = watchChildren(t);
  const tunnel = await startTunnel({ port: 4400, allow: ["a@x.io"], command: process.execPath, prefixArgs: [fake] });
  assert.equal(tunnel.url, ADDRESS);
  const [{ args, options, child }] = children;
  assert.deepEqual(args, [fake, ...tunnelArgs(4400, ["a@x.io"])]);
  assert.equal(options.windowsHide, true);
  assert.ok(!options.shell);
  tunnel.stop();
  await exited(child);
});

test("the service's own address in an error message is not taken for the tunnel's", async () => {
  const code = 'process.stderr.write(\'failed: Post "https://api.trycloudflare.com/tunnel": timeout\\n\')';
  await rejectsAs(startTunnel({ port: 4400, command: process.execPath, prefixArgs: ["-e", code, "--"] }), "exited");
});

test("a program that exits first rejects as exited, and a silent one as timeout", async (t) => {
  const children = watchChildren(t);
  await rejectsAs(startTunnel({ port: 4400, command: process.execPath, prefixArgs: [fake, "--fail"] }), "exited");
  await rejectsAs(startTunnel({ port: 4400, command: process.execPath, prefixArgs: [fake, "--silent"], timeoutMs: 300 }), "timeout");
  await exited(children[1].child);
});

test("a program that is not there rejects as missing", async () => {
  await rejectsAs(startTunnel({ port: 4400, command: join(project, "no-such-program") }), "missing");
  await rejectsAs(startTunnel({ port: 4400, command: null }), "missing");
});

test("an abandoned start ends the child", async (t) => {
  const children = watchChildren(t);
  const abort = new AbortController();
  const starting = startTunnel({ port: 4400, command: process.execPath, prefixArgs: [fake, "--silent"], signal: abort.signal });
  abort.abort();
  await rejectsAs(starting, "exited");
  await exited(children[0].child);
});

test("nothing is started for a port or an address that fails its check", async (t) => {
  const children = watchChildren(t);
  for (const options of [{ port: "4400" }, { port: 0 }, { port: 70000 }, { port: 4400, allow: ["--url@x.io"] }, { port: 4400, allow: "a@x.io" }]) {
    await rejectsAs(startTunnel({ ...options, command: process.execPath, prefixArgs: [fake] }), "invalid");
  }
  assert.equal(children.length, 0);
});

test("the program is the one named in PLUMB_TUNNEL, else cloudflared when it answers", () => {
  assert.equal(findTunnel({ PLUMB_TUNNEL: "/opt/tunnel" }), "/opt/tunnel");
  assert.equal(findTunnel({ PATH: project }), null);
});

test("email addresses are checked before they reach the program", () => {
  const bad = ["a b@x.io", "--url@x.io", "-a@x.io", "a@x.io,b@y.io", '"a"@x.io', "a'@x.io", "nope", "@x.io", "a@", "a@@x.io", "a*@x.io", "a@*.io", "a@x.io\n", "a\0@x.io", `${"a".repeat(250)}@x.io`, 7, null];
  for (const one of bad) assert.equal(validEmail(one), false, String(one));
  assert.equal(validEmail("ana@example.com"), true);
  assert.equal(validEmail("*@example.com"), true);
});

test("allowed addresses become one --allowed-mail argument", () => {
  assert.deepEqual(tunnelArgs(4400, ["a@x.io", "b@y.io"]), ["tunnel", "--url", "http://127.0.0.1:4400", "--allowed-mail", "a@x.io,b@y.io"]);
  assert.deepEqual(tunnelArgs(4400, []), ["tunnel", "--url", "http://127.0.0.1:4400"]);
});

test("stop ends the child process", async (t) => {
  const children = watchChildren(t);
  const tunnel = await viaFake({ port: 4400 });
  tunnel.stop();
  tunnel.stop();
  await tunnel.closed;
  const { child } = children[0];
  assert.ok(child.exitCode !== null || child.signalCode !== null);
});

test("sharing before a first release is refused", async () => {
  await assert.rejects(preview.share(), (error) => error.status === 409 && error.code === "no-release");
  assert.deepEqual(await post("api/share"), [409, { error: "no-release" }]);
  assert.equal(stub.calls.length, 0);
});

test("a share answers with the reviewers' link and shows in the owner's state only", async () => {
  preview.release();
  const url = `${ADDRESS}/r/${preview.reviewerSecret}/`;
  const endsAt = new Date(clock + 24 * HOUR).toISOString();
  assert.deepEqual(await post("api/share", { allow: ["a@x.io"] }), [200, { url, endsAt }]);
  assert.deepEqual([stub.calls[0].port, stub.calls[0].allow], [preview.port, ["a@x.io"]]);
  assert.deepEqual(await shareState(), { url, endsAt, allow: ["a@x.io"] });
  const theirs = JSON.parse((await send("GET", `/r/${preview.reviewerSecret}/api/state`)).body);
  assert.ok(!("share" in theirs));
  assert.deepEqual(await post("api/share"), [409, { error: "shared" }]);
  assert.deepEqual(await post("api/unshare"), [200, { share: null }]);
  assert.equal(stub.stopped, 1);
  assert.equal(await shareState(), null);
  assert.deepEqual(await post("api/unshare"), [200, { share: null }]);
  assert.equal(stub.stopped, 1);
});

test("the reviewers' link cannot start or end a share", async () => {
  preview.release();
  for (const path of ["api/share", "api/unshare"]) {
    assert.equal((await send("POST", `/r/${preview.reviewerSecret}/${path}`, "{}")).status, 404, path);
  }
  assert.equal(stub.calls.length, 0);
});

test("a share ends at its time limit and state shows none", async () => {
  preview.release();
  await preview.share({ hours: 2 });
  clock += 2 * HOUR - 1;
  assert.notEqual(await shareState(), null);
  clock += 1;
  assert.equal(await shareState(), null);
  assert.equal(stub.stopped, 1);
});

test("the timer ends a share that nobody asks about", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const share = createShare({ port: 4400, reviewerSecret: "s", now: () => clock, tunnel: stub.tunnel });
  await share.start({ hours: 1 });
  for (let minute = 1; minute <= 60; minute += 1) {
    assert.equal(stub.stopped, 0, `minute ${minute}`);
    clock += 60_000;
    t.mock.timers.tick(60_000);
  }
  assert.equal(stub.stopped, 1);
});

test("hours outside 1 to 168 are refused", async () => {
  preview.release();
  for (const hours of [0, 0.5, 169, -1, "24", null]) {
    assert.deepEqual(await post("api/share", { hours }), [400, { error: "invalid" }], String(hours));
  }
  for (const allow of ["a@x.io", ["a b@x.io"], [7], null]) {
    assert.deepEqual(await post("api/share", { allow }), [400, { error: "invalid" }], JSON.stringify(allow));
  }
  assert.equal(stub.calls.length, 0);
  for (const hours of [1, 168]) {
    assert.equal((await post("api/share", { hours }))[0], 200, String(hours));
    preview.unshare();
  }
});

test("a tunnel that cannot start is answered by what went wrong", async () => {
  preview.release();
  const working = stub.tunnel;
  for (const [code, status, error] of [["missing", 503, "tunnel-missing"], ["timeout", 502, "tunnel-failed"], ["exited", 502, "tunnel-failed"]]) {
    stub.tunnel = async () => {
      throw new TunnelError(code, "no tunnel");
    };
    assert.deepEqual(await post("api/share"), [status, { error }], code);
    assert.equal(await shareState(), null, code);
  }
  stub.tunnel = working;
  assert.equal((await post("api/share"))[0], 200);
});

test("a second share is refused while the first is still starting, and unshare abandons it", async (t) => {
  const children = watchChildren(t);
  preview.release();
  const silent = (options) => startTunnel({ ...options, command: process.execPath, prefixArgs: [fake, "--silent"] });
  const starting = rejectsAs(preview.share({ tunnel: silent }), "exited");
  await rejectsAs(preview.share(), "shared");
  preview.unshare();
  await starting;
  await exited(children[0].child);
  assert.equal(await shareState(), null);
});

test("a tunnel that arrives after unshare is stopped", async () => {
  preview.release();
  const late = stubTunnel();
  const starting = rejectsAs(preview.share({ tunnel: late.tunnel }), "exited");
  preview.unshare();
  await starting;
  assert.equal(late.stopped, 1);
  assert.equal(await shareState(), null);
});

test("a tunnel program that ends by itself ends the share", async (t) => {
  const children = watchChildren(t);
  preview.release();
  await preview.share({ tunnel: viaFake });
  const gone = once(children[0].child, "close");
  children[0].child.kill();
  await gone;
  assert.equal(await shareState(), null);
});

// The idle check runs on a real timer of idleMs at most; the time it compares is the test's clock.
const IDLE_MS = 20;
const idleCheck = () => sleep(IDLE_MS * 4);

for (const [how, end] of [
  ["unshare", (server) => server.unshare()],
  ["its time limit", () => (clock += 30 * HOUR)],
  ["its program ending", (_server, die) => die()],
]) {
  test(`the idle limit waits for a share, and starts afresh when ${how} ends it`, async (t) => {
    let die;
    const closed = new Promise((done) => (die = done));
    const tunnel = async () => ({ url: ADDRESS, stop: () => {}, closed });
    const server = await createPreview({ projectDir: project, root: "design", port: 0, idleMs: IDLE_MS, now: () => clock, tunnel });
    t.after(() => server.close());
    let idled = 0;
    server.onIdle(() => (idled += 1));
    server.release();
    await server.share();

    clock += 13 * HOUR;
    await idleCheck();
    assert.equal(idled, 0, "while shared");

    end(server, die);
    await idleCheck();
    assert.equal(idled, 0, "as the share ends");
    clock += IDLE_MS - 1;
    await idleCheck();
    assert.equal(idled, 0, "just short of the limit");
    clock += 1;
    await idleCheck();
    assert.equal(idled, 1);
  });
}

test("closing the server stops the tunnel", async (t) => {
  const children = watchChildren(t);
  preview.release();
  await preview.share({ tunnel: viaFake });
  await preview.close();
  await exited(children[0].child);
  await rejectsAs(preview.share({ tunnel: viaFake }), "exited");
  assert.equal(children.length, 1);
});
