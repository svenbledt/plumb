import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { findBrowser } from "../scripts/screenshot.mjs";
import { mapScrollToChapter, selectChapterSource } from "../scripts/scroll-world-engine.js";
import { startBrowser } from "./browser.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const engineSource = readFileSync(join(here, "..", "scripts", "scroll-world-engine.js"), "utf8");

test("mapScrollToChapter maps equal and weighted chapters and clamps overscroll", () => {
  const chapters = [{ id: "intro", weight: 1 }, { id: "craft", weight: 2 }, { id: "outro", weight: 1 }];
  const start = mapScrollToChapter(-0.25, chapters);
  assert.equal(start.index, 0);
  assert.equal(start.globalProgress, 0);
  assert.equal(start.localProgress, 0);

  const mid = mapScrollToChapter(0.5, chapters);
  assert.equal(mid.index, 1);
  assert.equal(mid.chapter.id, "craft");
  assert.equal(mid.localProgress, 0.5);

  const over = mapScrollToChapter(1.4, chapters);
  assert.equal(over.index, 2);
  assert.equal(over.globalProgress, 1);
  assert.equal(over.localProgress, 1);

  const single = mapScrollToChapter(0.6, [{ id: "only" }]);
  assert.equal(single.index, 0);
  assert.equal(single.localProgress, 0.6);
});

test("selectChapterSource picks mobileSrc on mobile and falls back cleanly when omitted", () => {
  const both = { src: "/desk.mp4", mobileSrc: "/mob.mp4", poster: "/still.webp" };
  const deskOnly = { src: "/desk.mp4", poster: "/still.webp" };
  const posterOnly = { poster: "/still.webp" };

  assert.equal(selectChapterSource(both, true), "/mob.mp4");
  assert.equal(selectChapterSource(both, false), "/desk.mp4");
  assert.equal(selectChapterSource(deskOnly, true), "/desk.mp4");
  assert.equal(selectChapterSource(posterOnly, true), "/still.webp");
  assert.equal(selectChapterSource({}, true), null);
});

test("scroll-world-engine drives storyboard chapters, reduced motion, and mobile fallback in a browser", { skip: !findBrowser() }, async () => {
  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { margin: 0; height: 4000px; }
    #stage { position: fixed; inset: 0; }
    .beat { display: none; }
    .beat[data-active="true"] { display: block; }
  </style>
</head>
<body>
  <div id="stage">
    <div class="beat" data-chapter="one">One</div>
    <div class="beat" data-chapter="two">Two</div>
    <div class="beat" data-chapter="three">Three</div>
  </div>
  <script type="module">
    import { createScrollWorld } from "/engine.js";
    const params = new URLSearchParams(location.search);
    if (params.get("reduced") === "1") {
      const orig = window.matchMedia.bind(window);
      window.matchMedia = (q) => q.includes("prefers-reduced-motion")
        ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} }
        : orig(q);
    }
    const world = createScrollWorld({
      container: document.getElementById("stage"),
      mode: params.get("mode") || "storyboard",
      mobileBreakpoint: 600,
      chapters: [
        { id: "one", src: "/one-desk.mp4", mobileSrc: "/one-mob.mp4", poster: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" },
        { id: "two", src: "/two-desk.mp4", poster: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" },
        { id: "three", src: "/three-desk.mp4", poster: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" },
      ],
    });
    window.__world = world;
  </script>
</body>
</html>`;

  const server = createServer((req, res) => {
    if (req.url?.startsWith("/engine.js")) {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
      res.end(engineSource);
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const browser = await startBrowser(findBrowser());

  try {
    const page = await browser.open(`http://127.0.0.1:${port}/`);
    await page.until("Boolean(window.__world)");

    const initial = await page.run("window.__world.getState()");
    assert.equal(initial.chapterId, "one");
    assert.equal(initial.reducedMotion, false);
    assert.equal(initial.activeSource, "/one-desk.mp4");

    await page.run("window.scrollTo(0, document.documentElement.scrollHeight - window.innerHeight); window.__world.update();");
    const endState = await page.run("window.__world.getState()");
    assert.equal(endState.chapterId, "three");
    assert.equal(endState.globalProgress, 1);

    const activeDom = await page.run('document.querySelector(\'[data-active="true"]\')?.dataset.chapter');
    assert.equal(activeDom, "three");

    await page.run("window.__world.destroy()");
    await page.close();

    const reducedPage = await browser.open(`http://127.0.0.1:${port}/?mode=video&reduced=1`);
    await reducedPage.until("Boolean(window.__world)");
    const reducedState = await reducedPage.run("window.__world.getState()");
    assert.equal(reducedState.reducedMotion, true);
    assert.equal(reducedState.effectiveMode, "storyboard");
    await reducedPage.close();
  } finally {
    await browser.close();
    server.close();
  }
});
