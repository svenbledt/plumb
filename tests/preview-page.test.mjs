import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { createContext, Script } from "node:vm";

import { FRAME_CSP, framePage, injectPointer, readPin } from "../scripts/preview-page.mjs";
import { createPreview } from "../scripts/preview-server.mjs";
import { findBrowser } from "../scripts/screenshot.mjs";

const browser = findBrowser();
const cleanup = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 };
const ROLES = ["owner", "reviewer"];
const scriptsIn = (html) => [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1]);

test("the frame page is one document with a nonce on every script and style", () => {
  for (const role of ROLES) {
    const html = framePage({ role, nonce: "abc" });
    assert.match(html, /^<!doctype html>/i);
    const tags = [...html.matchAll(/<(script|style)\b[^>]*>/g)];
    assert.deepEqual(tags.map((tag) => tag[1]).sort(), ["script", "style"]);
    for (const tag of tags) assert.match(tag[0], /nonce="abc"/);
    assert.doesNotMatch(html, /<[a-z][^>]*\s(style|on[a-z]+)=/, "the policy would drop these");
    assert.equal(scriptsIn(html).length, 1);
    for (const script of scriptsIn(html)) assert.doesNotThrow(() => new Script(script));
  }
});

test("the reviewer's page has no resolve or delete control", () => {
  assert.doesNotMatch(framePage({ role: "reviewer", nonce: "n" }), /data-action="(resolve|delete)"/);
  assert.match(framePage({ role: "owner", nonce: "n" }), /data-action="resolve"/);
  assert.match(framePage({ role: "owner", nonce: "n" }), /data-action="delete"/);
});

test("the page's script never assigns innerHTML", () => {
  for (const role of ROLES) {
    assert.doesNotMatch(framePage({ role, nonce: "n" }), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|createContextualFragment|srcdoc|\beval\b/);
  }
});

test("the design's frame is sandboxed without same-origin", () => {
  const frames = [...framePage({ role: "owner", nonce: "n" }).matchAll(/<iframe\b[^>]*>/g)];
  assert.equal(frames.length, 1);
  assert.match(frames[0][0], /\ssandbox="allow-scripts allow-forms"/);
  assert.match(frames[0][0], /\stitle="[^"]+"/);
});

test("every address in the page is relative, so it stays under the link's secret", () => {
  for (const role of ROLES) assert.doesNotMatch(framePage({ role, nonce: "n" }), /["'`](https?:)?\/\/|["'`]\/(api|raw|o|r)\b/);
});

test("injectPointer adds its script once, before </body>, and at the end when there is none", () => {
  const page = "<body><script>const s = '</body>';</script><p>$& $1</p></BODY ></html>";
  const at = page.indexOf("</BODY >");
  const out = injectPointer(page);
  const added = out.length - page.length;
  assert.ok(out.startsWith(page.slice(0, at)), "what comes before is untouched");
  assert.ok(out.endsWith("</BODY ></html>"));
  assert.match(out.slice(at, at + added), /^<script>[\s\S]+<\/script>$/);

  const bare = injectPointer("<p>half a file");
  assert.ok(bare.startsWith("<p>half a file<script>"));
  assert.ok(bare.endsWith("</script>"));
  assert.equal(scriptsIn(bare).length, 1);
  assert.match(injectPointer(""), /^<script>[\s\S]+<\/script>$/);
});

// Runs the design-side script in a stand-in for the design's window.
function runInDesign({ standalone = false } = {}) {
  const sent = [];
  const listeners = {};
  const scrolls = [];
  let removed = 0;
  const parent = { postMessage: (message, origin) => sent.push({ message, origin }) };
  const window = {
    location: { origin: "http://127.0.0.1:4400", pathname: "/r/secret/raw/landing.html" },
    addEventListener: (type, listener) => (listeners[type] = listener),
    scrollTo: (options) => scrolls.push(options.top),
    scrollY: 0,
    document: { currentScript: { remove: () => (removed += 1) }, querySelector: () => null },
  };
  window.window = window;
  window.parent = standalone ? window : parent;
  const before = Object.keys(window);
  new Script(scriptsIn(injectPointer(""))[0]).runInContext(createContext(window));
  const receive = (data, source = parent) => listeners.message({ data, source });
  // Through JSON, since objects made inside the context have other prototypes.
  const messages = () => JSON.parse(JSON.stringify(sent));
  return { receive, messages, scrolls, listeners, removed: () => removed, added: Object.keys(window).filter((key) => !before.includes(key)) };
}

test("the design's script leaves nothing behind and does nothing outside the preview", () => {
  const framed = runInDesign();
  assert.deepEqual(framed.added, [], "no name in the global scope");
  assert.equal(framed.removed(), 1, "its own element is gone from the design");
  assert.deepEqual(framed.messages(), [{ message: { plumb: "screen", screen: "landing" }, origin: "http://127.0.0.1:4400" }]);

  const alone = runInDesign({ standalone: true });
  assert.deepEqual(alone.messages(), []);
  assert.deepEqual(alone.listeners, {});
});

test("the design's script obeys only its parent, and only messages with the plumb field", () => {
  const { receive, scrolls } = runInDesign();
  receive({ plumb: "scroll", y: 100 }, {});
  for (const data of [null, undefined, "scroll", 5, [], {}, { type: "scroll", y: 100 }, { plumb: "other", y: 100 }]) receive(data);
  for (const y of ["100", NaN, Infinity, -1, null, undefined]) receive({ plumb: "scroll", y });
  for (const pins of [null, "x", {}]) receive({ plumb: "pins", pins });
  assert.deepEqual(scrolls, []);
  receive({ plumb: "scroll", y: 100 });
  assert.deepEqual(scrolls, [100]);
});

test("a pin from the design is checked before it is used, and copied field by field", () => {
  const pin = { selector: "main > p", x: 0, y: 1, width: 390 };
  assert.deepEqual(readPin({ ...pin, extra: "dropped" }), pin);
  assert.deepEqual(readPin({ ...pin, selector: "a".repeat(499), width: 8000 }).width, 8000);
  for (const value of [null, undefined, "main", 4, [], {}]) assert.equal(readPin(value), null);
  const wrong = [
    { selector: "" }, { selector: "a".repeat(500) }, { selector: ["main"] },
    { x: -0.1 }, { x: 1.1 }, { x: "0" }, { x: NaN }, { y: 2 }, { y: null },
    { width: 99 }, { width: 8001 }, { width: Infinity }, { width: "390" },
  ];
  for (const change of wrong) assert.equal(readPin({ ...pin, ...change }), null, JSON.stringify(change));
});

test("the policy allows nothing from elsewhere", () => {
  assert.equal(
    FRAME_CSP("n"),
    "default-src 'none'; style-src 'nonce-n'; script-src 'nonce-n'; frame-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
  );
});

async function rendered(url, profile) {
  // The virtual clock runs ahead of a frame in another process, which a sandboxed frame is unless told otherwise.
  const args = [
    "--disable-features=IsolateSandboxedIframes",
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--virtual-time-budget=8000", `--user-data-dir=${profile}`, "--window-size=1280,900", "--dump-dom", url,
  ];
  return (await promisify(execFile)(browser, args, { timeout: 45_000, maxBuffer: 8 * 1024 * 1024 })).stdout;
}

test("in a browser, markup in a comment is text and a lost place is said to be lost", { skip: browser === null && "no browser on this machine" }, async () => {
  const project = mkdtempSync(join(tmpdir(), "plumb-page-"));
  mkdirSync(join(project, "design"));
  writeFileSync(join(project, "design", "landing.html"), "<!doctype html><body><h1>Bread</h1></body>");
  const preview = await createPreview({ projectDir: project, root: "design", port: 0 });
  try {
    const post = async (path, body) => {
      const answer = await fetch(preview.ownerUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      assert.equal(answer.status, 201);
      return answer.json();
    };
    const hostile = "<img src=x onerror=alert(1)></script><b>bold</b>";
    const pin = { x: 0.5, y: 0.5, width: 900 };
    const { id } = await post("api/comments", { screen: "landing", author: "<i>Ana</i>", text: hostile, pin: { ...pin, selector: "h1" } });
    await post(`api/comments/${id}/replies`, { author: "<u>Bo</u>", text: hostile });
    await post("api/comments", { screen: "landing", author: "Cy", text: "gone", pin: { ...pin, selector: "footer > img" } });

    const html = (await rendered(preview.ownerUrl, join(project, "browser"))).replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "");
    assert.equal(html.match(/&lt;img src=x onerror=alert\(1\)&gt;&lt;\/script&gt;&lt;b&gt;bold&lt;\/b&gt;/g)?.length, 2, "comment and reply");
    assert.match(html, /&lt;i&gt;Ana&lt;\/i&gt;/);
    assert.match(html, /&lt;u&gt;Bo&lt;\/u&gt;/);
    assert.doesNotMatch(html, /<(img|b|i|u)\b/);
    const lost = [...html.matchAll(/<p class="lost"([^>]*)>([^<]*)/g)].filter(([, attributes]) => !attributes.includes("hidden"));
    assert.deepEqual(lost.map(([, , words]) => words), ["Place 2 is no longer on the page"]);
  } finally {
    await preview.close();
    rmSync(project, cleanup);
  }
});
