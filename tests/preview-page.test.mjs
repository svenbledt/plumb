import assert from "node:assert/strict";
import { channel } from "node:diagnostics_channel";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createContext, Script } from "node:vm";

import { FRAME_CSP, framePage, injectPointer, pageStamp, readPin } from "../scripts/preview-page.mjs";
import { createPreview } from "../scripts/preview-server.mjs";
import { findBrowser } from "../scripts/screenshot.mjs";
import { startBrowser } from "./browser.mjs";

const browserPath = findBrowser();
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

test("the reviewer's page has no reply, resolve or delete control", () => {
  const theirs = framePage({ role: "reviewer", nonce: "n" });
  assert.doesNotMatch(theirs, /data-action="|<textarea name="reply"/);
  assert.match(theirs, /<form id="composer"/);
  assert.match(framePage({ role: "owner", nonce: "n" }), /data-action="reply"/);
  assert.match(framePage({ role: "owner", nonce: "n" }), /data-action="resolve"/);
  assert.match(framePage({ role: "owner", nonce: "n" }), /data-action="delete"/);
});

test("a page carries the stamp its server gives, and any change to the page changes it", () => {
  for (const hosted of [false, true]) {
    const stamps = ROLES.map((role) => pageStamp({ role, hosted }));
    for (const [at, role] of ROLES.entries()) {
      for (const nonce of ["a", "b"]) assert.ok(framePage({ role, nonce, hosted, files: `/${nonce}/` }).includes(` data-page="${stamps[at]}"`));
    }
    assert.match(stamps.join(), /^[0-9a-z]+,[0-9a-z]+$/);
    assert.notEqual(stamps[0], stamps[1]);
  }
  assert.notEqual(pageStamp({ role: "owner" }), pageStamp({ role: "owner", hosted: true }));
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
    // A design with a scrollbar of its own, so that nothing is put into this stand-in.
    getComputedStyle: () => ({ scrollbarColor: "red blue" }),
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

test("only the browser's own load event is reported, not one the design makes", () => {
  const { listeners, messages } = runInDesign();
  const loads = () => messages().filter(({ message }) => message.plumb === "loaded").length;
  listeners.load({ isTrusted: false });
  assert.equal(loads(), 0);
  listeners.load({ isTrusted: true });
  assert.equal(loads(), 1);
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

test("the page is dark whatever the system says, and hands no colour scheme to the design", () => {
  const style = /<style[^>]*>([\s\S]*?)<\/style>/.exec(framePage({ role: "owner", nonce: "n" }))[1];
  assert.doesNotMatch(style, /prefers-color-scheme|light-dark\(/);
  assert.match(style, /:root \{[^}]*color-scheme: dark;/);
  assert.match(style, /#design \{[^}]*color-scheme: normal;/);
});

test("each side is told what comes after the preview: the same page, or a new link", () => {
  assert.match(framePage({ role: "owner", nonce: "n" }), /data-words="For now, this preview is completed\. If a new one is needed for review, it'll show up here\."/);
  assert.match(framePage({ role: "reviewer", nonce: "n" }), /data-words="For now, this preview is completed\. If a new one is needed for review, you'll get a new link\."/);
});

test("the page's own scrollbars have its greys", () => {
  const style = /<style[^>]*>([\s\S]*?)<\/style>/.exec(framePage({ role: "owner", nonce: "n" }))[1];
  const rules = [...style.matchAll(/([^{}]+)\{[^{}]*scrollbar[^{}]*\}/g)];
  assert.equal(rules.length, 1);
  assert.match(rules[0][0], /\.panel, \.thread, textarea \{ scrollbar-color: var\(--edge\) var\(--panel\); scrollbar-width: thin; \}/);
});

test("the policy allows nothing from elsewhere", () => {
  assert.equal(
    FRAME_CSP("n"),
    "default-src 'none'; style-src 'nonce-n'; script-src 'nonce-n'; frame-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  );
});

describe("in a browser", { skip: browserPath === null && "no browser on this machine" }, () => {
  const PIN = { selector: "h1", x: 0.5, y: 0.5, width: 900 };
  const LOST = "[...document.querySelectorAll('.lost')].filter((one) => !one.hidden).map((one) => one.textContent).join()";
  let browser;
  let project;
  let preview;
  let page;

  const design = (html, name = "landing") => writeFileSync(join(project, "design", `${name}.html`), `<!doctype html><body>${html}</body>`);
  async function show(hash = "") {
    // Until the server has noticed the test's own files; the page would otherwise load the design a second time.
    for (let quiet = null; quiet !== preview.revision; await sleep(500)) quiet = preview.revision;
    page = await browser.open(preview.ownerUrl + hash);
  }
  const press = (id) => page.run(`document.getElementById(${JSON.stringify(id)}).click()`);
  const fromDesign = (message) => page.inDesign(`parent.postMessage(${JSON.stringify({ plumb: message[0], ...message[1] })}, "*")`);
  // Long enough for a message to have been handled, for the checks that nothing happens.
  const settle = () => sleep(200);
  const polls = (count) => page.until(`performance.getEntriesByType("resource").filter(({ name }) => name.includes("api/state")).length >= ${count}`);

  async function post(path, body, status = 201) {
    const answer = await fetch(preview.ownerUrl + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    assert.equal(answer.status, status);
    return answer.json();
  }
  const comment = (over) => post("api/comments", { screen: "landing", author: "Ana", text: "too small", pin: null, ...over });

  before(async () => {
    browser = await startBrowser(browserPath);
  });
  after(() => browser?.close());
  beforeEach(async () => {
    project = mkdtempSync(join(tmpdir(), "plumb-page-"));
    mkdirSync(join(project, "design"));
    design("<h1>Bread</h1>");
    preview = await createPreview({ projectDir: project, root: "design", port: 0 });
  });
  afterEach(async () => {
    await page?.close();
    page = null;
    await preview.close();
    rmSync(project, cleanup);
  });

  test("markup in a comment is text, and a lost place is said to be lost", async () => {
    const hostile = "<img src=x onerror=alert(1)></script><b>bold</b>";
    const { id } = await comment({ author: "<i>Ana</i>", text: hostile, pin: PIN });
    await post(`api/comments/${id}/replies`, { author: "<u>Bo</u>", text: hostile });
    await comment({ pin: { ...PIN, selector: "footer > img" } });
    await show();
    await page.until(`${LOST} === "Place 2 is no longer on the page"`);
    assert.deepEqual(await page.run("[...document.querySelectorAll('.words')].map((one) => one.textContent)"), [hostile, hostile, "too small"]);
    assert.deepEqual(await page.run("[...document.querySelectorAll('.author')].map((one) => one.textContent)"), ["<i>Ana</i>", "<u>Bo</u>", "Ana"]);
    assert.equal(await page.run("document.querySelectorAll('.panel img, .panel b, .panel i, .panel u').length"), 0);
  });

  test("a reviewer reads the replies and writes comments, and can do nothing to those there", async () => {
    preview.release();
    const { id } = await comment();
    await post(`api/comments/${id}/replies`, { author: "Bo", text: "Larger now" });
    page = await browser.open(`http://127.0.0.1:${preview.port}/r/${preview.reviewerSecret}/`);
    await page.until("document.querySelector('.replies .words')?.textContent === 'Larger now'");
    assert.equal(await page.run("document.querySelectorAll('.thread button, .thread form').length"), 0);
    await page.run("(() => { document.getElementById('name').value = 'Cy'; document.getElementById('text').value = 'Better'; document.getElementById('composer').requestSubmit(); })()");
    await page.until("[...document.querySelectorAll('#open > li > .words')].some((one) => one.textContent === 'Better')");
    await page.until("document.getElementById('notice').textContent === 'Sent.'");
  });

  test("only the design's own window is listened to", async () => {
    await comment({ pin: PIN });
    await show();
    await page.untilInDesign("document.querySelector('plumb-marks') !== null");
    await settle();
    await page.run("postMessage({ plumb: 'pins', missing: [1] }, '*')");
    await settle();
    assert.equal(await page.run(LOST), "", "the same words from the page's own window");
    await fromDesign(["pins", { missing: [1] }]);
    await page.until(`${LOST} === "Place 1 is no longer on the page"`);
  });

  test("a pin is taken only while pointing, and only when it is valid", async () => {
    await show();
    await page.untilInDesign("document.querySelector('h1') !== null");
    await page.until("document.title.startsWith('landing')");
    await fromDesign(["pointed", { pin: PIN }]);
    await settle();
    assert.equal(await page.run("document.getElementById('place').hidden"), true, "nobody asked for it");

    await press("point");
    await fromDesign(["pointed", { pin: { ...PIN, x: 7 } }]);
    await page.until("document.getElementById('notice').textContent.startsWith('That place could not be marked')");
    assert.equal(await page.run("document.getElementById('place').hidden"), true);

    await press("point");
    await fromDesign(["pointed", { pin: PIN }]);
    await page.until("!document.getElementById('place').hidden");
  });

  test("the page cannot be framed by a site that has its address, and the design only by the page", async () => {
    const seen = [];
    const elsewhere = createServer((request, answer) => {
      if (request.url.startsWith("/seen")) seen.push(request.url);
      answer.writeHead(200, { "Content-Type": "text/html" });
      answer.end(`<body><iframe id="page" src="${preview.ownerUrl}"></iframe><iframe id="raw" src="${preview.ownerUrl}raw/landing.html"></iframe></body>`);
    });
    elsewhere.listen(0, "127.0.0.1");
    await once(elsewhere, "listening");
    try {
      design("<h1>Bread</h1><script>new Image().src = 'http://127.0.0.1:" + elsewhere.address().port + "/seen'</script>");
      page = await browser.open(`http://127.0.0.1:${elsewhere.address().port}/`);
      await page.until("document.readyState === 'complete' && frames.length === 2");
      await sleep(500);
      assert.deepEqual(seen, [], "the design's script never ran in another site's frame");
      await page.close();
      await show();
      await page.untilInDesign("document.querySelector('h1') !== null");
      assert.equal(seen.length > 0, true, "it does in the preview");
    } finally {
      elsewhere.closeAllConnections();
      elsewhere.close();
    }
  });

  test("a page of the design can still show another one in a frame", async () => {
    design("<h1>About</h1>", "about");
    design("<iframe src='about.html'></iframe>");
    await show();
    await page.untilInDesign("location.pathname.endsWith('/raw/about.html') && document.querySelector('h1')?.textContent === 'About'");
  });

  test("a changed file shows by itself, scrolled to where it was", async () => {
    const tall = (title) => design(`<h1>${title}</h1><div style="height: 5000px"></div>`);
    tall("Bread");
    await show();
    await page.untilInDesign("document.querySelector('h1').textContent === 'Bread' && document.readyState === 'complete'");
    await settle();
    await page.inDesign("scrollTo(0, 1200)");
    await settle();
    tall("Rye");
    await page.untilInDesign("document.querySelector('h1').textContent === 'Rye' && scrollY === 1200");
  });

  // The next server at the same link, as preview.mjs starts one.
  async function restart() {
    const link = { port: preview.port, secret: preview.ownerSecret };
    await preview.close();
    return async () => (preview = await createPreview({ projectDir: project, root: "design", port: link.port, link }));
  }
  const ENDED = "document.getElementById('ended').innerText.trim()";

  test("a preview that ended says so, and the next one shows in the same page with nothing lost", async () => {
    await show();
    await page.untilInDesign("document.querySelector('h1').textContent === 'Bread'");
    await page.run("(() => { const text = document.getElementById('text'); text.value = 'Half a thought'; text.focus(); })()");
    const next = await restart();
    await page.until("document.getElementById('offline').textContent.startsWith('The preview is not answering')");
    assert.equal(await page.run(ENDED), "", "a short silence is no end");
    await page.until(`${ENDED} === "For now, this preview is completed. If a new one is needed for review, it'll show up here."`);
    assert.equal(await page.run("document.getElementById('offline').textContent"), "");
    const top = "document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('#ended') !== null";
    assert.equal(await page.run(top), true, "it covers the page");
    assert.equal(await page.run("getComputedStyle(document.getElementById('text')).visibility"), "hidden");

    design("<h1>Rye</h1>");
    await next();
    await page.untilInDesign("document.querySelector('h1').textContent === 'Rye'");
    assert.equal(await page.run(ENDED), "");
    assert.equal(await page.run(top), false);
    assert.equal(await page.run("document.getElementById('text').value"), "Half a thought");
    assert.equal(await page.run("getComputedStyle(document.getElementById('text')).visibility"), "visible");
  });

  test("a server that starts again before the page missed it is still seen to be another", async () => {
    await show();
    await page.untilInDesign("document.querySelector('h1').textContent === 'Bread'");
    const revision = preview.revision;
    const next = await restart();
    design("<h1>Rye</h1>");
    await next();
    // Its count starts over, and may well be where the old one's was.
    assert.ok(preview.revision <= revision);
    await page.untilInDesign("document.querySelector('h1').textContent === 'Rye'");
  });

  // A tab from an earlier Plumb: its page is not the one the server makes now.
  const OLDER = "(window.old = true, document.body.dataset.page = 'older')";
  const STATUS = "document.getElementById('offline').textContent";

  test("a tab left open from an earlier Plumb loads the new page by itself, and only once", async () => {
    await show();
    await page.until("document.title.startsWith('landing')");
    await page.run(OLDER);
    await page.until("window.old === undefined && document.title.startsWith('landing')");
    // As with a copy kept on the way here, which would be the old page again.
    await page.run(OLDER);
    await page.until(`${STATUS} === "The preview was updated. Reload this page to get the new one."`);
    await polls(6);
    assert.equal(await page.run("window.old"), true);
  });

  test("a tab with something half written in it waits until that is sent", async () => {
    await show();
    await page.until("document.title.startsWith('landing')");
    await page.run("(() => { document.getElementById('name').value = 'Ana'; document.getElementById('text').value = 'Half a thought'; })()");
    await page.run(OLDER);
    await page.until(`${STATUS} === "The preview was updated. This page reloads when your text is sent."`);
    await polls(5);
    assert.deepEqual(await page.run("[window.old, document.getElementById('text').value]"), [true, "Half a thought"]);
    await page.run("document.getElementById('composer').requestSubmit()");
    await page.until("window.old === undefined && document.querySelectorAll('#open > li').length === 1");
    assert.equal(await page.run(STATUS), "");
  });

  const SCROLLBAR = "getComputedStyle(document.documentElement).scrollbarColor";
  test("the design's window scrollbar has the page's greys, in the preview only, and nothing in the design changes", async () => {
    design('<div id="list" style="height: 5000px; overflow: auto">Bread</div>');
    await show();
    await page.untilInDesign(`${SCROLLBAR} === "rgb(138, 138, 138) rgb(31, 31, 31)"`);
    assert.equal(await page.inDesign("getComputedStyle(document.getElementById('list')).scrollbarColor"), "auto");
    assert.equal(await page.inDesign("document.documentElement.hasAttribute('style')"), false);
    await page.close();
    page = await browser.open(`${preview.ownerUrl}raw/landing.html`);
    await page.until("document.getElementById('list') !== null && document.readyState === 'complete'");
    assert.equal(await page.run(SCROLLBAR), "auto");
  });

  for (const [rule, color] of [
    ["html { scrollbar-color: red blue }", "rgb(255, 0, 0) rgb(0, 0, 255)"],
    ["::-webkit-scrollbar { width: 8px }", "auto"],
    ["::-webkit-scrollbar { display: none }", "auto"],
    ["::-webkit-scrollbar-thumb { background: red }", "auto"],
  ]) {
    test(`a design with a scrollbar of its own keeps it: ${rule}`, async () => {
      design(`<style>${rule}</style><h1>Bread</h1>`);
      await show();
      await page.untilInDesign("document.querySelector('h1') !== null && document.readyState === 'complete'");
      await settle();
      assert.equal(await page.inDesign(SCROLLBAR), color);
    });
  }

  test("comments appear by themselves and are drawn again only when they changed", async () => {
    const { id } = await comment();
    await post(`api/comments/${id}/replies`, { author: "Bo", text: "first" });
    await show();
    await page.until("document.querySelector('.replies > li') !== null");
    await page.run("document.querySelector('.replies > li').kept = true");
    await polls((await page.run("performance.getEntriesByType('resource').filter(({ name }) => name.includes('api/state')).length")) + 2);
    assert.equal(await page.run("document.querySelector('.replies > li').kept"), true);
    await post(`api/comments/${id}/replies`, { author: "Bo", text: "second" });
    await page.until("document.querySelectorAll('.replies > li').length === 2");
  });

  test("a reply sent on a resolved comment opens it again and keeps the keyboard's place", async () => {
    const { id } = await comment();
    await post(`api/comments/${id}/resolve`, { resolved: true }, 200);
    await show();
    await page.until("document.querySelector('#resolved > li') !== null");
    await page.run(`(() => {
      document.getElementById("name").value = "Bo";
      document.getElementById("resolved-part").open = true;
      document.querySelector("#resolved [data-action=reply]").click();
      document.querySelector("#resolved form textarea").value = "still small";
      document.querySelector("#resolved form button").click();
    })()`);
    await page.until("document.querySelector('#open > li .replies > li') !== null");
    assert.equal(await page.run("document.getElementById('resolved-part').hidden"), true);
    await page.until("document.activeElement === document.querySelector('#open [data-action=reply]')");
  });

  test("a late answer for the screen before does not show over the new one", async () => {
    design("<h1>About</h1>", "about");
    await comment({ text: "on landing" });
    await comment({ text: "on about", screen: "about" });
    await show("#screen=landing");
    const words = "document.getElementById('open').textContent";
    await page.until(`${words}.includes("on landing")`);
    await page.run(`(() => {
      const real = fetch;
      window.fetch = async (...request) => {
        const answer = await real(...request);
        if (!window.release && String(request[0]).includes("screen=landing")) await new Promise((go) => (window.release = go));
        return answer;
      };
    })()`);
    await page.until("window.release !== undefined");
    await page.run("(() => { const list = document.getElementById('screens'); list.value = 'about'; list.dispatchEvent(new Event('change')); })()");
    await page.until(`${words}.includes("on about")`);
    const after = await page.run(`(async () => { release(); await new Promise((go) => setTimeout(go, 100)); return ${words}; })()`);
    assert.match(after, /on about/);
    assert.doesNotMatch(after, /on landing/);
  });

  test("a design that leaves by itself is put back once, then the page stops and says so", async () => {
    design("<h1>Bread</h1><script>setTimeout(() => (location.href = 'https://plumb.invalid/'), 50)</script>");
    await show();
    await page.run("(() => { window.loads = 0; document.getElementById('design').addEventListener('load', () => (loads += 1)); })()");
    await page.until("!document.getElementById('left').hidden");
    const loads = await page.run("loads");
    assert.ok(loads <= 4, `two of its own and two refused, not ${loads}`);
    await sleep(3000);
    assert.equal(await page.run("loads"), loads, "and no more");
    assert.match(await page.run("document.getElementById('left').innerText"), /by itself/);
    assert.equal(await page.run("document.getElementById('notice').textContent"), "", "no word that it was put back");

    await press("again");
    await page.until(`loads > ${loads} && !document.getElementById('left').hidden`);
    design("<h1>Stays</h1>");
    await page.untilInDesign("document.querySelector('h1').textContent === 'Stays'");
    await sleep(1500);
    assert.equal(await page.run("document.getElementById('left').hidden"), true);
  });

  test("a followed link that leaves the design brings it back", async () => {
    await show();
    await page.untilInDesign("document.querySelector('h1') !== null && document.readyState === 'complete'");
    await sleep(1500);
    await page.inDesign("setTimeout(() => (location.href = 'https://plumb.invalid/'))");
    await page.until("document.getElementById('notice').textContent.startsWith('That page is not part of the preview')");
    await page.untilInDesign("document.querySelector('h1') !== null");
    assert.equal(await page.run("document.getElementById('left').hidden"), true);
  });

  test("a design that makes a load event of its own is still seen to leave", async () => {
    await show();
    await page.untilInDesign("document.querySelector('h1') !== null && document.readyState === 'complete'");
    await sleep(1500);
    await page.inDesign("dispatchEvent(new Event('load'))");
    await settle();
    await page.inDesign("setTimeout(() => (location.href = 'https://plumb.invalid/'))");
    await page.until("document.getElementById('notice').textContent.startsWith('That page is not part of the preview')");
  });

  // A round trip to the design takes as long as the design is busy, which says nothing about where its frame is.
  test("a design busy after it loaded is not said to have left, and is not loaded again", async (t) => {
    let asked = 0;
    const requests = channel("http.server.request.start");
    const note = ({ request }) => (asked += request.url.includes("/raw/") ? 1 : 0);
    requests.subscribe(note);
    t.after(() => requests.unsubscribe(note));
    design('<h1>Bread</h1><script>addEventListener("load", () => setTimeout(() => { const end = Date.now() + 2500; while (Date.now() < end); }))</script>');
    await show();
    const shown = preview.revision;
    await page.untilInDesign("document.querySelector('h1') !== null && document.readyState === 'complete'");
    await sleep(4000);
    // A system that reports the test's own file late has the page load it once more, which is not the matter here.
    assert.ok(asked >= 1 && asked <= 1 + preview.revision - shown, `the design was asked for ${asked} times`);
    assert.equal(await page.run("document.getElementById('notice').textContent"), "");
    assert.equal(await page.run("document.getElementById('left').hidden"), true);
    assert.equal(await page.run("document.getElementById('design').hidden"), false);
  });

  test("a part of an open modal dialog can be pointed at, and does not notice", async () => {
    design(`<h1>Bread</h1><dialog><button id="buy">Buy</button></dialog><script>
      window.noticed = [];
      const buy = document.getElementById("buy");
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) buy.addEventListener(type, () => noticed.push(type));
      document.querySelector("dialog").showModal();
    </script>`);
    await show();
    await page.untilInDesign("document.querySelector('dialog').open");
    await page.until("document.title.startsWith('landing')");
    await settle();
    await press("point");
    await settle();
    const [left, top] = await page.run("(() => { const { x, y } = document.getElementById('design').getBoundingClientRect(); return [x, y]; })()");
    const [x, y] = await page.inDesign("(() => { const { x, y, width, height } = buy.getBoundingClientRect(); return [x + width / 2, y + height / 2]; })()");
    await page.click(left + x, top + y);
    await page.until("!document.getElementById('place').hidden");
    assert.deepEqual(await page.inDesign("noticed"), []);
    assert.equal(await page.inDesign("document.querySelector('dialog').open"), true);
    assert.equal(await page.inDesign("document.querySelector('plumb-marks').matches(':popover-open')"), true, "the mark is above the dialog");
    await page.click(left + x, top + y);
    await page.untilInDesign("noticed.includes('click')");

    await page.run("(() => { document.getElementById('name').value = 'Ana'; document.getElementById('text').value = 'Bigger'; document.getElementById('composer').requestSubmit(); })()");
    await page.until("document.querySelector('#open .mark') !== null");
    const { comments } = await (await fetch(`${preview.ownerUrl}api/state?screen=landing`)).json();
    assert.equal(comments[0].pin.selector, "#buy");
  });

  // Where something in the design is, in the page's own coordinates.
  async function placeOf(selector) {
    const at = "(({ x, y, width, height }) => [x, y, width, height])";
    const [left, top] = await page.run(`${at}(document.getElementById("design").getBoundingClientRect())`);
    const [x, y, width, height] = await page.inDesign(`${at}(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
    return { x: left + x, y: top + y, width, height };
  }
  async function startPointing() {
    // Added after the script's own listener, so it runs once that one is done.
    await page.inDesign("window.pointing = false; addEventListener('message', ({ data }) => (window.pointing = data.on === true || pointing))");
    await press("point");
    await page.untilInDesign("pointing");
  }
  async function pointAt(selector) {
    const { x, y, width, height } = await placeOf(selector);
    await startPointing();
    await page.click(x + width / 2, y + height / 2);
    await page.until("!document.getElementById('place').hidden");
  }
  async function pinSent() {
    await page.run("(() => { document.getElementById('name').value = 'Ana'; document.getElementById('text').value = 'Bigger'; document.getElementById('composer').requestSubmit(); })()");
    await page.until("document.querySelector('#open .mark') !== null");
    return (await (await fetch(`${preview.ownerUrl}api/state?screen=landing`)).json()).comments[0].pin.selector;
  }

  const MENU = `<style>#menu, #more { inset: auto; margin: 0; left: 20px; width: 200px; height: 80px } #menu { top: 20px } #more { top: 200px }</style>
    <div id="toast" popover="manual" style="inset: auto; top: 0; right: 0; margin: 0">Saved</div>
    <h1 id="under">A heading that lies beneath the menu</h1><p id="beside" style="margin: 300px 0 0 300px">Beside</p>
    <div id="menu" popover><button id="inside">Inside</button><div id="more" popover>More</div></div>`;
  const OPEN = "[...document.querySelectorAll('#menu, #more')].filter((one) => one.matches(':popover-open')).map((one) => one.id).join()";

  for (const [target, words] of [["#inside", "a part of an open popover"], ["#beside", "a part beside open popovers"]]) {
    test(`${words} can be pointed at, and they stay open`, async () => {
      design(`${MENU}<script>toast.showPopover(); menu.showPopover(); more.showPopover()</script>`);
      await show();
      await page.untilInDesign(`${OPEN} === "menu,more"`);
      await settle();
      await pointAt(target);
      assert.equal(await page.inDesign(OPEN), "menu,more");
      assert.equal(await pinSent(), target);
    });
  }

  test("the part pressed is the one pinned, even when it is gone before the release", async () => {
    design('<h1>Bread</h1><p id="gone">Gone in a moment</p><p>Below</p>');
    await show();
    await page.untilInDesign("document.getElementById('gone') !== null");
    const { x, y, height } = await placeOf("#gone");
    await startPointing();
    await page.mouse("mouseMoved", x + 5, y + height / 2);
    await page.mouse("mousePressed", x + 5, y + height / 2);
    await page.inDesign("gone.style.display = 'none'");
    await page.mouse("mouseReleased", x + 5, y + height / 2);
    await page.until("!document.getElementById('place').hidden");
    assert.equal(await pinSent(), "#gone");
  });

  test("popovers inside a modal dialog stay open too", async () => {
    design(`<dialog style="width: 600px; height: 500px">${MENU}</dialog><script>document.querySelector("dialog").showModal(); toast.showPopover(); menu.showPopover(); more.showPopover()</script>`);
    await show();
    await page.untilInDesign(`${OPEN} === "menu,more"`);
    await settle();
    for (const target of ["#inside", "#beside"]) {
      await pointAt(target);
      assert.equal(await page.inDesign(OPEN), "menu,more", target);
      await press("unpoint");
    }
  });

  test("the layer the marks are drawn on paints nothing over the design, whatever its styles say", async () => {
    design(`<style>
        @keyframes shade { from, to { background: rgba(0, 0, 0, 0.6) } }
        ::backdrop, *::backdrop { display: block !important; background: rgba(0, 0, 0, 0.6) !important; animation: shade 1s infinite !important }
        dialog { width: 300px; height: 200px; background: #ffffff }
      </style><h1>Bread</h1><dialog>Two loaves</dialog><script>document.querySelector("dialog").showModal()</script>`);
    await show();
    await page.untilInDesign("document.querySelector('dialog').open");
    await settle();
    const { x, y } = await placeOf("dialog");
    const look = async () => [await page.picture(x + 150, y + 100, 40, 40), await page.picture(x + 150, y - 60, 40, 40)];
    const before = await look();
    await press("point");
    await page.untilInDesign("document.querySelector('plumb-marks')?.matches(':popover-open')");
    await settle();
    assert.equal(await page.inDesign("getComputedStyle(document.querySelector('plumb-marks'), '::backdrop').display"), "none");
    assert.ok((await look()).every((picture, index) => picture === before[index]), "in the dialog and beside it, the same pixels");
  });

  test("the dark page does not turn the design dark", async () => {
    await show();
    await page.untilInDesign("document.querySelector('h1') !== null");
    assert.equal(await page.inDesign("matchMedia('(prefers-color-scheme: dark)').matches"), false, "the machine is set to light");
    assert.equal(await page.run("getComputedStyle(document.documentElement).colorScheme"), "dark");
  });
});
