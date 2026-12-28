import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import worker, { HostedPreview } from "../scripts/hosted-worker.mjs";
import { findBrowser } from "../scripts/screenshot.mjs";
import { startBrowser } from "./browser.mjs";
import { hostedPreview } from "./fixtures/cloudflare.mjs";
import { serveHosted } from "./fixtures/serve-hosted.mjs";

const browserPath = findBrowser();
const keys = { owner: "owner-secret", reviewer: "reviewer-secret", files: "files-secret", agent: "agent-secret" };
const HERE_AGAIN = "For now, this preview is completed. If a new one is needed for review, it'll show up here.";
const NEW_LINK = "For now, this preview is completed. If a new one is needed for review, you'll get a new link.";
const ENDED = "document.getElementById('ended-words').textContent";
const OFFLINE = "document.getElementById('offline').textContent";
// The page asks again at once when its tab is looked at, so no test waits for its slow clock.
const LOOK = "document.dispatchEvent(new Event('visibilitychange'))";

describe("the hosted page in a browser", { skip: browserPath === null && "no browser on this machine" }, () => {
  let browser;
  let site;
  let served;
  let page;

  before(async () => (browser = await startBrowser(browserPath)));
  after(() => browser?.close());
  beforeEach(async () => {
    site = hostedPreview({ worker, HostedPreview, keys });
    served = await serveHosted(site);
    await agent("POST", "end", { ends: Date.now() + 3600e3 });
    await release(1, "<h1>Bread</h1><p id=where></p>");
  });
  afterEach(async () => {
    await page?.close();
    page = null;
    await served.close();
  });

  async function agent(method, path, body) {
    const raw = body instanceof Uint8Array;
    const answer = await site.fetch(`/a/${path}`, {
      method,
      headers: { Authorization: `Bearer ${keys.agent}`, "Content-Type": "application/json" },
      body: raw || body === undefined ? body : JSON.stringify(body),
    });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    return answer.status === 204 ? null : answer.json();
  }
  async function release(number, html) {
    const content = new TextEncoder().encode(html);
    const { upload } = await agent("POST", "upload", { number, files: [{ path: "home.html", size: content.length }] });
    await agent("PUT", `upload/${upload}/0/0`, content);
    await agent("POST", `upload/${upload}/done`);
  }
  const show = async (letter) => (page = await browser.open(`${served.url}/${letter}/${letter === "o" ? keys.owner : keys.reviewer}/`));
  const heading = (words) => page.untilInDesign(`document.querySelector('h1').textContent === '${words}'`);

  test("a reviewer sees the release, writes a comment, and sees the next release", async () => {
    await show("r");
    await heading("Bread");
    assert.equal(await page.run("document.getElementById('version').textContent"), "Version 1");
    await page.run("(() => { document.getElementById('name').value = 'Ann'; document.getElementById('text').value = 'Too dark'; document.getElementById('composer').requestSubmit(); })()");
    await page.until("document.querySelector('#open .words')?.textContent === 'Too dark'");
    assert.equal(await page.run("document.querySelector('[data-action]')"), null);
    await release(2, "<h1>Rye</h1>");
    await page.run(LOOK);
    await heading("Rye");
  });

  test("the host's page shows the version too, and the design cannot learn the host's link", async () => {
    await show("o");
    await heading("Bread");
    assert.equal(await page.run("document.getElementById('version').textContent"), "Version 1");
    const known = await page.inDesign("[location.href, document.referrer, document.baseURI, ...(location.ancestorOrigins ?? [])].join(' ')");
    assert.match(known, /files-secret/);
    assert.doesNotMatch(known, /owner-secret|reviewer-secret/);
  });

  test("the host opens a comment's view in the version that is online", async () => {
    const moment = { width: 800, height: 500, scrollbar: 0, dark: false, x: 0, y: 700, scrolled: [], animations: [], media: [], state: null };
    const tall = (words) => `<h1>${words}</h1><p style="height: 4000px"></p>`;
    const words = "document.getElementById('moment').innerText.split('\\n')[0]";
    await release(2, tall("Rye"));
    await agent("POST", "comments/add", { screen: "home", author: "Ann", text: "Look", pin: null, moment, seen: { kind: "release", number: 2 } });
    await show("o");
    await heading("Rye");
    await page.run("document.querySelector('[data-action=view]').click()");
    await page.untilInDesign("scrollY === 700 && innerWidth === 800");
    assert.equal(await page.run(words), "What Ann saw in version 2, in a window of 800 × 500.");
    await release(3, tall("Oat"));
    await page.run(LOOK);
    await heading("Oat");
    await page.untilInDesign("scrollY === 700");
    await page.until(`${words} === "What Ann saw, shown in version 3. Version 2 is no longer online."`);
  });

  test("a preview past its end says that the next version shows up here, and then shows it", async () => {
    await show("r");
    await heading("Bread");
    const meta = await site.storage.get("meta");
    await site.storage.put("meta", { ...meta, ends: Date.now() - 1 });
    await page.run(LOOK);
    await page.until(`${ENDED} === "${HERE_AGAIN}"`);
    await agent("POST", "end", { ends: Date.now() + 3600e3 });
    await release(2, "<h1>Rye</h1>");
    await page.run(LOOK);
    await heading("Rye");
    assert.equal(await page.run(ENDED), "");
  });

  test("a preview that was removed says that a new link will come, to the host as well", async () => {
    await show("o");
    await heading("Bread");
    served.mode = "removed";
    await page.run(LOOK);
    await page.until(`${ENDED} === "${NEW_LINK}"`);
    assert.equal(await page.run(OFFLINE), "");
  });

  test("a lost connection is not taken for the end, however long it lasts", async () => {
    await show("r");
    await heading("Bread");
    served.mode = "offline";
    await page.run(LOOK);
    await page.until(`${OFFLINE} !== ""`);
    await sleep(10_500);
    await page.run(LOOK);
    await sleep(300);
    assert.equal(await page.run(ENDED), "");
    assert.match(await page.run(OFFLINE), /^The preview cannot be reached\. Check your connection\./);
    served.mode = "up";
    await page.run(LOOK);
    await page.until(`${OFFLINE} === ""`);
  });

  test("a hidden tab asks for nothing", async () => {
    await show("r");
    await heading("Bread");
    await page.run(`Object.defineProperty(document, "hidden", { configurable: true, value: true }); ${LOOK}`);
    await sleep(300);
    const before = served.asked.length;
    await sleep(16_000);
    assert.equal(served.asked.length, before);
    await page.run(`Object.defineProperty(document, "hidden", { configurable: true, value: false }); ${LOOK}`);
    await sleep(500);
    assert.equal(served.asked.length, before + 1);
  });
});
