// The moment a comment keeps: taken from a design and put back, in a real browser.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { readMoment } from "../scripts/comment-rules.mjs";
import { createPreview } from "../scripts/preview-server.mjs";
import { findBrowser } from "../scripts/screenshot.mjs";
import { startBrowser } from "./browser.mjs";

const browserPath = findBrowser();

// A page with one of everything a moment holds: a turning square, one that came in on its own, a list, and a canvas
// that draws the time since the page was opened.
const MOVING = `<style>
    body { margin: 0; height: 6000px } #turn, #in { position: fixed; top: 100px; width: 80px; height: 80px; background: #a33 }
    #turn { left: 100px; animation: turn 8s linear infinite } #in { left: 300px; animation: come 50ms both }
    #late { position: absolute; top: 2500px; left: 40px; transition: opacity 4s linear; opacity: 0 } #late.there { opacity: 1 }
    #list { position: fixed; top: 300px; left: 100px; width: 200px; height: 100px; overflow: auto }
    @keyframes turn { to { transform: rotate(360deg) } } @keyframes come { from { opacity: 0 } }
  </style>
  <h1 style="margin: 0">Bread</h1><div id="turn"></div><div id="in"></div><p id="late">Late</p>
  <div id="list"><div style="height: 1000px">Loaves</div></div><button id="far" style="position: absolute; top: 4000px">Far</button>
  <script>
    let place = 0;
    let held = false;
    window.log = [];
    addEventListener("plumb:save", ({ detail }) => (detail.state = { place }));
    addEventListener("plumb:show", ({ detail }) => { log.push(detail.state); held = true; place = detail.state?.place ?? 0; });
    (function frame() { if (!held) place += 1; requestAnimationFrame(frame); })();
    new IntersectionObserver(([{ isIntersecting }]) => isIntersecting && late.classList.add("there")).observe(late);
  </script>`;

describe("the moment of a comment", { skip: browserPath === null && "no browser on this machine" }, () => {
  let browser;
  let project;
  let preview;
  let page;

  const design = (html, name = "landing") => writeFileSync(join(project, "design", `${name}.html`), `<!doctype html><body>${html}</body>`);
  async function show(hash = "", url = preview.ownerUrl) {
    for (let quiet = null; quiet !== preview.revision; await sleep(500)) quiet = preview.revision;
    page = await browser.open(url + hash);
    await page.untilInDesign("performance.getEntriesByType('navigation')[0]?.loadEventEnd > 0 && document.body !== null");
    await page.until("document.title.startsWith('landing')");
    // The page puts the design's scroll position back at its load, which would undo what a test does before that.
    await sleep(300);
  }
  const reviewer = () => `http://127.0.0.1:${preview.port}/r/${preview.reviewerSecret}/`;
  const commentsNow = async () => (await (await fetch(`${preview.ownerUrl}api/state?screen=landing`)).json()).comments;

  before(async () => (browser = await startBrowser(browserPath)));
  after(() => browser?.close());
  beforeEach(async () => {
    project = mkdtempSync(join(tmpdir(), "plumb-moment-"));
    mkdirSync(join(project, "design"));
    design(MOVING);
    preview = await createPreview({ projectDir: project, root: "design", port: 0 });
  });
  afterEach(async () => {
    await page?.close();
    page = null;
    await preview.close();
    rmSync(project, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  // Speaks to the design in the page's place, and returns what it answers.
  const ask = (message, answer) => page.run(`new Promise((done) => {
    const frame = document.getElementById("design").contentWindow;
    addEventListener("message", function heard({ source, data }) {
      if (source !== frame || data.plumb !== ${JSON.stringify(answer)}) return;
      removeEventListener("message", heard);
      done(data);
    });
    frame.postMessage(${JSON.stringify(message)}, "*");
    setTimeout(done, 5000, {});
  })`);
  const tell = (message) => page.run(`document.getElementById("design").contentWindow.postMessage(${JSON.stringify(message)}, "*")`);
  const ANGLE = "Math.round(new DOMMatrix(getComputedStyle(document.getElementById('turn')).transform).a * 1000)";

  test("the design gives its window, its scrolling, its running animations and its own state", async () => {
    await show();
    await page.untilInDesign("document.getElementById('in').getAnimations()[0].playState === 'finished'");
    await page.inDesign("(scrollTo(0, 1800), document.getElementById('list').scrollTop = 120, 0)");
    await page.untilInDesign("scrollY === 1800 && document.getElementById('late').getAnimations().length === 1");
    const { moment } = await ask({ plumb: "save" }, "saved");
    assert.deepEqual(readMoment(moment), moment, "the server will take it as it is");
    const [width, height, bar] = await page.inDesign("[innerWidth, innerHeight, innerWidth - document.documentElement.clientWidth]");
    assert.deepEqual([moment.width, moment.height, moment.scrollbar, moment.dark, moment.x, moment.y], [width, height, bar, false, 0, 1800]);
    assert.deepEqual(moment.scrolled, [{ selector: "#list", x: 0, y: 120 }]);
    assert.deepEqual(moment.animations.map(({ selector, pseudo, name }) => [selector, pseudo, name]), [["#late", null, "opacity"], ["#turn", null, "turn"]], "the one that is over is left out");
    assert.ok(moment.animations[1].time > 0);
    assert.ok(JSON.parse(moment.state).place > 0);
  });

  const MOMENT = {
    width: 900, height: 600, scrollbar: 0, dark: false, x: 0, y: 1800, scrolled: [{ selector: "#list", x: 0, y: 120 }],
    animations: [{ selector: "#turn", pseudo: null, name: "turn", time: 9000 }], media: [], state: '{"place":77}',
  };

  test("a moment is put back and stays", async () => {
    await show();
    await tell({ plumb: "show", moment: MOMENT, selector: null });
    await page.untilInDesign("scrollY === 1800 && document.getElementById('list').scrollTop === 120");
    await page.untilInDesign(`${ANGLE} === 707`);
    await sleep(400);
    assert.equal(await page.inDesign(ANGLE), 707, "an eighth of a turn, still");
    assert.deepEqual(await page.inDesign("[place, log.at(-1)]"), [77, { place: 77 }]);
    // Told again at the design's load event, it changes nothing.
    await tell({ plumb: "show", moment: MOMENT, selector: null });
    await sleep(200);
    assert.deepEqual(await page.inDesign(`[${ANGLE}, scrollY, place]`), [707, 1800, 77]);
  });

  test("an animation that starts only once the page is scrolled is held at its time too", async () => {
    await show();
    const late = { selector: "#late", pseudo: null, name: "opacity", time: 1000 };
    await tell({ plumb: "show", moment: { ...MOMENT, y: 2300, animations: [late] }, selector: null });
    await page.untilInDesign("getComputedStyle(late).opacity === '0.25'");
    await sleep(300);
    assert.equal(await page.inDesign("getComputedStyle(late).opacity"), "0.25");
  });

  test("an animation the moment does not name is brought to its end, or stopped when it has none", async () => {
    await show();
    await tell({ plumb: "show", moment: { ...MOMENT, y: 2300, animations: [] }, selector: null });
    await page.untilInDesign("getComputedStyle(late).opacity === '1'");
    const angle = await page.inDesign(ANGLE);
    await sleep(200);
    assert.equal(await page.inDesign(ANGLE), angle);
  });

  test("a video stands at its time and does not start by itself", async () => {
    // A stand-in with the parts of a video the script uses, as no file here can be played by every browser.
    design(`<video id="clip"></video><script>
      let time = 0, paused = false;
      Object.defineProperties(clip, {
        currentTime: { get: () => time, set: (next) => (time = next) }, paused: { get: () => paused }, readyState: { value: 4 },
        pause: { value: () => (paused = true) }, play: { value: () => (paused = false) },
      });
      setInterval(() => { clip.play(); if (!paused) time += 0.1; }, 100);
    </script>`);
    await show();
    await page.untilInDesign("clip.currentTime > 0.25");
    const { moment } = await ask({ plumb: "save" }, "saved");
    assert.equal(moment.media[0].selector, "#clip");
    assert.ok(moment.media[0].time > 0.25);
    await tell({ plumb: "show", moment: { ...moment, media: [{ selector: "#clip", time: 3.2 }] }, selector: null });
    await page.untilInDesign("clip.currentTime >= 3.2");
    assert.ok((await page.inDesign("clip.currentTime")) < 3.6);
    await page.untilInDesign("clip.paused");
  });

  test("a marked part that is out of sight is scrolled to, and one in sight moves nothing", async () => {
    await show();
    await tell({ plumb: "show", moment: MOMENT, selector: "#far" });
    await page.untilInDesign("(({ top, bottom }) => top > 0 && bottom < innerHeight)(far.getBoundingClientRect())");
    await tell({ plumb: "show", moment: MOMENT, selector: "#turn" });
    await page.untilInDesign("scrollY === 1800");
  });

  test("a page that is still too short gets to its place once it has grown", async () => {
    design("<h1>Bread</h1><div id='tall'></div><script>setTimeout(() => (tall.style.height = '5000px'), 1200)</script>");
    await show();
    await tell({ plumb: "show", moment: { ...MOMENT, scrolled: [], animations: [] }, selector: null });
    await page.untilInDesign("scrollY === 1800");
  });

  test("a crowded page's moment still fits, with what is in the window kept first", async () => {
    const dots = Array.from({ length: 400 }, (_, index) => `<i class="a-rather-long-name-for-a-dot" style="display: block; height: 40px; animation: turn 9s infinite">${index}</i>`).join("");
    design(`<style>@keyframes turn { to { rotate: 1turn } }</style><main><section><div>${dots}</div></section></main>`);
    await show();
    await page.inDesign("scrollTo(0, 8000)");
    await page.untilInDesign("scrollY === 8000");
    const { moment } = await ask({ plumb: "save" }, "saved");
    assert.deepEqual(readMoment(moment), moment);
    assert.ok(moment.animations.length > 20);
    assert.match(moment.animations[0].selector, /nth-of-type\((1[89]|2[0-3])\d\)$/);
  });

  test("a design whose own state cannot be kept says so, and the rest is saved", async () => {
    design("<h1>Bread</h1><script>window.warned = []; console.warn = (...words) => warned.push(words.join(' ')); addEventListener('plumb:save', ({ detail }) => (detail.state = 'x'.repeat(5000)))</script>");
    await show();
    assert.equal((await ask({ plumb: "save" }, "saved")).moment.state, null);
    assert.match(await page.inDesign("warned.join()"), /4000 bytes/);
    design("<h1>Bread</h1><script>addEventListener('plumb:save', ({ detail }) => { detail.state = {}; detail.state.itself = detail.state; })</script>");
    await page.untilInDesign("document.scripts[0].textContent.includes('itself')");
    assert.equal((await ask({ plumb: "save" }, "saved")).moment.state, null);
  });

  // ---------- written on the page ----------

  const type = (words) => page.run(`(() => { const text = document.getElementById("text"); text.value = ${JSON.stringify(words)}; text.dispatchEvent(new Event("input")); })()`);
  const send = () => page.run("(() => { document.getElementById('name').value = 'Ana'; document.getElementById('composer').requestSubmit(); })()");
  const sent = async () => {
    await page.until("document.getElementById('notice').textContent === 'Sent.'");
    return (await commentsNow()).at(-1);
  };
  const scrollDesign = async (y) => {
    await page.inDesign(`scrollTo(0, ${y})`);
    await page.untilInDesign(`scrollY === ${y}`);
  };

  test("a comment that points keeps the moment of the press, whatever the page does until it is sent", async () => {
    preview.release();
    await show("", reviewer());
    await scrollDesign(1800);
    await page.run("document.getElementById('point').click()");
    await page.untilInDesign("document.querySelector('plumb-marks') !== null");
    const [left, top] = await page.run("(({ x, y }) => [x, y])(document.getElementById('design').getBoundingClientRect())");
    await page.click(left + 140, top + 140);
    await page.until("!document.getElementById('place').hidden");
    await scrollDesign(0);
    await type("Spins too fast");
    await send();
    const { pin, moment, seen } = await sent();
    assert.deepEqual([pin.selector, moment.y, seen], ["#turn", 1800, { kind: "release", number: 1 }]);
  });

  test("a comment that points at nothing keeps the moment its first letter was typed", async () => {
    await show();
    await scrollDesign(1800);
    await type("T");
    await sleep(200);
    await scrollDesign(400);
    await type("Too dark");
    await send();
    assert.equal((await sent()).moment.y, 1800);
    await type("A second one");
    await send();
    assert.equal((await sent()).moment.y, 400, "a moment of its own");
  });

  test("a design that does not answer holds up no comment", async () => {
    design("<h1>Bread</h1><script>addEventListener('message', (event) => event.stopImmediatePropagation())</script>");
    await show();
    await type("Too dark");
    await send();
    assert.equal((await sent()).moment, null);
  });

  // ---------- opened again ----------

  async function post(body, base = preview.ownerUrl) {
    const answer = await fetch(`${base}api/comments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ screen: "landing", author: "Ana", text: "Look", pin: null, moment: MOMENT, ...body }) });
    assert.equal(answer.status, 201);
    return (await answer.json()).id;
  }
  const VIEW = "[data-action=view]";
  const WORDS = "document.getElementById('moment').innerText.split('\\n')[0]";
  const heading = (words) => page.untilInDesign(`document.querySelector('h1').textContent === '${words}' && document.readyState === 'complete'`);
  const press = (id) => page.run(`document.getElementById("${id}").click()`);
  const openView = async () => {
    await page.until(`document.querySelector("${VIEW}") !== null && !document.querySelector("${VIEW}").hidden`);
    await page.run(`document.querySelector("${VIEW}").click()`);
  };

  test("a reviewer's comment opens in the release it was written on, with a switch to the design as it is", async () => {
    preview.release();
    await post({}, reviewer());
    design(MOVING.replace("Bread", "Rye"));
    await show();
    await heading("Rye");
    await openView();
    await heading("Bread");
    await page.untilInDesign(`scrollY === 1800 && innerWidth === 900 && innerHeight === 600 && ${ANGLE} === 707`);
    assert.equal(await page.run(WORDS), "What Ana saw in version 1, in a window of 900 × 600.");
    assert.equal(await page.run(`document.querySelector("${VIEW}").getAttribute("aria-pressed")`), "true");
    const [frame, room] = await page.run("['design', 'window'].map((id) => (({ left, top, right, bottom, width, height }) => ({ left, top, right, bottom, ratio: width / height }))(document.getElementById(id).getBoundingClientRect()))");
    assert.ok(frame.left >= room.left && frame.right <= room.right + 1 && frame.bottom <= room.bottom + 1, "all of it is in view");
    assert.ok(Math.abs(frame.ratio - 1.5) < 0.01);

    await press("other-version");
    await heading("Rye");
    await page.untilInDesign("scrollY === 1800");
    assert.equal(await page.run(WORDS), "What Ana saw in version 1, shown in the design as it is now.");
    await press("other-version");
    await heading("Bread");

    await press("leave");
    await heading("Rye");
    await page.untilInDesign("scrollY === 0 && innerWidth > 900");
    assert.equal(await page.run("document.getElementById('moment').hidden"), true);
  });

  test("the owner's own comment opens in the design as it is, and follows it at the same moment", async () => {
    await post({});
    await show();
    await openView();
    await page.untilInDesign("scrollY === 1800 && place === 77");
    assert.equal(await page.run(WORDS), "What Ana saw, shown in the design as it is now.");
    assert.equal(await page.run("document.getElementById('other-version').hidden"), true);
    design(MOVING.replace("Bread", "Rye"));
    await heading("Rye");
    await page.untilInDesign("scrollY === 1800 && place === 77");
  });

  test("a comment on a release that is no longer kept says so", async () => {
    preview.release();
    await post({}, reviewer());
    await show();
    await page.until(`document.querySelector("${VIEW}") !== null`);
    rmSync(join(project, ".plumb", "released", "1"), { recursive: true });
    const looks = "performance.getEntriesByType('resource').filter(({ name }) => name.includes('api/state')).length";
    await page.until(`${looks} >= ${(await page.run(looks)) + 2}`);
    await openView();
    await page.untilInDesign("scrollY === 1800");
    assert.equal(await page.run(WORDS), "What Ana saw, shown in the design as it is now. Version 1 is no longer kept.");
  });

  test("a click on a comment's words opens its view, one that selects them does not", async () => {
    await post({});
    await show();
    await page.until("document.querySelector('#open .words') !== null");
    await page.run("(() => { getSelection().selectAllChildren(document.querySelector('#open .words')); document.querySelector('#open .words').click(); })()");
    await sleep(200);
    assert.equal(await page.run("document.getElementById('moment').hidden"), true);
    await page.run("(() => { getSelection().removeAllRanges(); document.querySelector('#open .words').click(); })()");
    await page.untilInDesign("scrollY === 1800");
  });

  test("a comment written while an older release is shown belongs to that release", async () => {
    preview.release();
    await post({}, reviewer());
    preview.release();
    await show();
    await openView();
    await page.untilInDesign("location.pathname.includes('/released/1/') && scrollY === 1800");
    await type("This was better");
    await send();
    const { seen, moment } = await sent();
    assert.deepEqual([seen, moment.y, moment.width], [{ kind: "release", number: 1 }, 1800, 900]);
  });

  test("a phone's view has no scrollbar and the writer's own colour scheme", async () => {
    design(MOVING.replace("<style>", "<style>:root { color-scheme: light dark } "));
    await post({ moment: { ...MOMENT, width: 390, height: 700, dark: true } });
    await show();
    assert.equal(await page.inDesign("matchMedia('(prefers-color-scheme: dark)').matches"), false);
    await openView();
    await page.untilInDesign("innerWidth === 390 && document.documentElement.clientWidth === 390 && matchMedia('(prefers-color-scheme: dark)').matches");
  });

  test("the view closes when its comment is deleted, and when another width is chosen", async () => {
    const id = await post({});
    await show();
    await openView();
    await page.untilInDesign("innerWidth === 900");
    await press("width-phone");
    await page.untilInDesign("innerWidth === 390 && scrollY === 0");
    await openView();
    await page.untilInDesign("innerWidth === 900");
    await fetch(`${preview.ownerUrl}api/comments/${id}`, { method: "DELETE" });
    await page.until("document.getElementById('moment').hidden");
    await page.untilInDesign("innerWidth === 390");
  });

  test("a comment without a moment, or with one that cannot be read, has no view to open", async () => {
    const id = await post({ moment: null });
    await post({ text: "spoiled" });
    const file = join(project, ".plumb", "comments", "landing.json");
    writeFileSync(file, readFileSync(file, "utf8").replace('"width": 900', '"width": "900"'));
    await show();
    await page.until("document.querySelectorAll('#open > li').length === 2");
    assert.deepEqual(await page.run(`[...document.querySelectorAll("${VIEW}")].map((one) => one.hidden)`), [true, true], id);
  });

  test("a place that an older release does not have is not called lost", async () => {
    preview.release();
    await post({}, reviewer());
    design(`${MOVING}<footer id="new">New</footer>`);
    await post({ pin: { selector: "#new", x: 0, y: 0, width: 900 }, moment: null });
    await show();
    await heading("Bread");
    await openView();
    await page.untilInDesign("location.pathname.includes('/released/1/') && scrollY === 1800");
    await sleep(300);
    assert.equal(await page.run("[...document.querySelectorAll('.lost')].every((one) => one.hidden)"), true);
  });

  test("the address of a look shows the moment alone, at its own size, with its own mark", async () => {
    preview.release();
    await post({ pin: { selector: "h1", x: 0, y: 0, width: 900 } }, reviewer());
    const id = await post({ pin: { selector: "#turn", x: 0.5, y: 0.5, width: 900 } }, reviewer());
    design(MOVING.replace("Bread", "Rye"));
    await show(`#screen=landing&look=${id}`);
    await heading("Bread");
    await page.untilInDesign("scrollY === 1800 && innerWidth === 900 && innerHeight === 600");
    const box = "(({ x, y, width, height }) => [x, y, width, height])(document.getElementById('design').getBoundingClientRect())";
    assert.deepEqual(await page.run(box), [0, 0, 900, 600]);
    assert.equal(await page.run("document.querySelector('.panel').offsetParent === null && document.querySelector('.bar').offsetParent === null"), true);
    await page.close();
    await show(`#screen=landing&look=${id}&now=1`);
    await heading("Rye");
    await page.untilInDesign("scrollY === 1800");
  });
});
