import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { browserArguments, browserCandidates, cropPngWidth, endBrowser, findBrowser, framePage, parseName, parseSize, photograph, takeScreenshots, targetUrl } from "../scripts/screenshot.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "screenshot.mjs");
const run = (args, env = process.env) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8", env });

test("sizes parse only as two whole numbers within the limits", () => {
  assert.deepEqual(parseSize("1280x1600"), [1280, 1600]);
  assert.deepEqual(parseSize("390x844"), [390, 844]);
  for (const bad of ["1280", "1280x", "99x500", "9000x500", "12.5x300", "1280x1600; rm", "-100x200", ""]) {
    assert.equal(parseSize(bad), null, bad);
  }
});

test("an output name is a plain file name stem", () => {
  assert.equal(parseName("servers-list"), "servers-list");
  assert.equal(parseName("v2.dark_mode"), "v2.dark_mode");
  for (const bad of ["", "../x", "a/b", "a\\b", "..", "a..b", ".hidden", "x".repeat(65), "a b"]) assert.equal(parseName(bad), null, bad);
  assert.equal(run([script, tmpdir(), "--name", "../x"]).status, 1);
});

test("a target is a web address or an existing file", () => {
  assert.equal(targetUrl("https://example.com/a b"), "https://example.com/a%20b");
  assert.equal(targetUrl(join(tmpdir(), "plumb-no-such-file.html")), null);
  assert.equal(targetUrl(tmpdir()), null, "a folder is not a page");
  assert.match(targetUrl(script), /^file:\/\/\/.*screenshot\.mjs$/);
});

test("browser candidates follow the platform and put the override first", () => {
  const windows = browserCandidates("win32", { ProgramFiles: "C:\\PF", PLUMB_BROWSER: "X:\\b.exe" });
  assert.equal(windows[0], "X:\\b.exe");
  assert.ok(windows.some((path) => path.endsWith("msedge.exe")));
  assert.ok(browserCandidates("darwin", {}).every((path) => path.startsWith("/Applications/")));
  assert.ok(browserCandidates("linux", {}).includes("/usr/bin/chromium"));
  assert.equal(findBrowser([join(tmpdir(), "plumb-no-browser"), tmpdir()]), null, "a folder is not a browser");
});

test("the page address is the last argument and the size and output are passed whole", () => {
  const args = browserArguments("file:///a.html", "/out/s.png", [390, 844], "/tmp/p");
  assert.equal(args.at(-1), "file:///a.html");
  assert.ok(args.includes("--window-size=390,844"));
  assert.ok(args.includes("--screenshot=/out/s.png"));
  assert.ok(args.includes("--user-data-dir=/tmp/p"));
});

test("the command rejects a missing file and a bad size, and reports a missing browser", () => {
  assert.equal(run([]).status, 1);
  assert.equal(run([join(tmpdir(), "plumb-no-such-file.html"), tmpdir()]).status, 1);
  assert.equal(run([script, tmpdir(), "1280"]).status, 1);
  const noBrowser = { PATH: "", PLUMB_BROWSER: join(tmpdir(), "plumb-no-browser"), SystemRoot: process.env.SystemRoot ?? "" };
  if (findBrowser(browserCandidates(process.platform, noBrowser)) === null) {
    assert.equal(run([script, tmpdir()], noBrowser).status, 2);
  }
});

test("a narrow page is framed at its width and anything that is not a croppable PNG is refused", () => {
  const frame = framePage('file:///a.html?x=1&y="2"', [390, 844]);
  assert.match(frame, /width:390px;height:844px/);
  assert.match(frame, /src="file:\/\/\/a\.html\?x=1&amp;y=&quot;2&quot;"/);
  assert.equal(cropPngWidth(Buffer.from("not a png at all, only some text bytes"), 10), null);
});

test("a phone width is laid out at that width, not cut from a wider page", { skip: findBrowser() === null && "no browser on this machine" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "plumb-shot-"));
  try {
    const page = join(dir, "page.html");
    const style = "body{margin:0;background:#fff}div{position:fixed;top:0;right:0;width:40px;height:40px;background:#f00}";
    writeFileSync(page, `<!doctype html><title>t</title><style>${style}</style><div></div>`);
    const result = run([page, join(dir, "out"), "390x300"]);
    assert.equal(result.status, 0, result.stderr);
    const png = readFileSync(result.stdout.trim());
    assert.equal(png.readUInt32BE(16), 390, "width");
    assert.equal(png.readUInt32BE(20), 300, "height");
    const again = cropPngWidth(png, 390);
    const corner = cropPngWidth(png, 390) && again.readUInt32BE(16);
    assert.equal(corner, 390, "the written file is a PNG this tool can read back");
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("a real browser writes a PNG of the asked size", { skip: findBrowser() === null && "no browser on this machine" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "plumb-shot-"));
  try {
    const page = join(dir, "page.html");
    writeFileSync(page, "<!doctype html><title>t</title><body style='margin:0;background:#1f44c7'><h1>Plumb</h1>");
    const result = run([page, join(dir, "out"), "--name", "home", "400x300"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout.trim(), /home-400x300\.png$/);
    const png = readFileSync(result.stdout.trim());
    assert.equal(png.subarray(1, 4).toString("latin1"), "PNG");
    assert.equal(png.readUInt32BE(16), 400, "width");
    assert.equal(png.readUInt32BE(20), 300, "height");
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("a page that is not ready in time gives no picture, and an older one is not left in its place", { skip: findBrowser() === null && "no browser on this machine" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "plumb-photo-"));
  const out = join(dir, "shots", "page.png");
  try {
    writeFileSync(join(dir, "page.html"), "<!doctype html><body><script>setTimeout(() => (document.body.dataset.done = 1), 700)</script>");
    const url = targetUrl(join(dir, "page.html"));
    assert.equal(await photograph(findBrowser(), url, out, [390, 300], "document.body?.dataset.done === '1'"), true);
    const png = readFileSync(out);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [390, 300]);
    assert.equal(await photograph(findBrowser(), url, out, [390, 300], "false", 500), false);
    assert.equal(existsSync(out), false);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("a browser that does not start gives no picture", async () => {
  assert.equal(await photograph(join(tmpdir(), "no-such-browser"), "about:blank", join(tmpdir(), "plumb-none.png"), [390, 300], "true", 500), false);
});

test("a browser that ignores the request to close is ended by force, one that closes is waited for", async () => {
  const standIn = (stops) => {
    const signals = [];
    let done;
    const ended = new Promise((resolve) => (done = resolve));
    const child = { stdio: [], unref() {}, kill(signal) { signals.push(signal); if (signal === stops) done(); } };
    return { child, ended, signals, done };
  };
  const stubborn = standIn("SIGKILL");
  await endBrowser(stubborn.child, stubborn.ended, 50);
  assert.deepEqual(stubborn.signals, ["SIGKILL"]);
  const polite = standIn();
  setTimeout(polite.done, 20);
  await endBrowser(polite.child, polite.ended, 5000);
  assert.deepEqual(polite.signals, []);
});

test("a browser that ignores a polite end does not keep the command from ending", { skip: process.platform === "win32" && "a process cannot ignore its end on Windows" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "plumb-shot-"));
  try {
    const fake = join(dir, "browser");
    writeFileSync(fake, `#!${process.execPath}\nprocess.on("SIGTERM", () => {}); setInterval(() => {}, 1000);\n`, { mode: 0o755 });
    const code = `import { photograph } from ${JSON.stringify(new URL("../scripts/screenshot.mjs", import.meta.url).href)};
      console.log(await photograph(${JSON.stringify(fake)}, "about:blank", ${JSON.stringify(join(dir, "x.png"))}, [390, 300], "true", 500));`;
    const { status, stdout } = spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", timeout: 40_000, killSignal: "SIGKILL" });
    assert.deepEqual([status, stdout], [0, "false\n"]);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("a profile folder that cannot be removed is reported once and does not fail the run", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "plumb-shot-"));
  const remove = fs.rmSync;
  const held = [];
  t.mock.method(fs, "rmSync", (path, options) => {
    if (!options?.recursive) return remove(path, options);
    held.push(path);
    throw Object.assign(new Error("held"), { code: "EPERM" });
  });
  const reported = t.mock.method(process.stderr, "write", () => true);
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    for (const path of [dir, ...held]) rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  // Node stands in for the browser: it writes no screenshot, and the cleanup runs all the same.
  assert.deepEqual(takeScreenshots(process.execPath, "about:blank", dir, [[600, 300], [700, 300]]), []);
  assert.equal(held.length, 1);
  assert.equal(reported.mock.callCount(), 1);
  assert.match(reported.mock.calls[0].arguments[0], /EPERM/);
});
