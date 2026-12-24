// The page around a design in the preview: the design in a sandboxed frame, the comments beside it, and the small
// script put into the design that finds and marks the places comments point at.
//
// The two talk by postMessage only, in objects with a `plumb` field:
//   page to design:  scroll { y }, pins { pins: [{ n, selector, x, y }] }, point { on }
//   design to page:  screen { screen } once it runs, scroll { y }, pins { missing: [n] }, pointed { pin }, where a pin
//                    of null means the user gave up pointing
// Functions named ...Script are sent to the browser as their own source, so they use nothing from this module.

export function FRAME_CSP(nonce) {
  return (
    `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; ` +
    "frame-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'"
  );
}

// A pin the server will accept, or null. It comes from the design, whose own scripts could send anything.
export function readPin(value) {
  const { selector, x, y, width } = value ?? {};
  const within = (number, min, max) => Number.isFinite(number) && number >= min && number <= max;
  if (typeof selector !== "string" || selector === "" || selector.length >= 500) return null;
  return within(x, 0, 1) && within(y, 0, 1) && within(width, 100, 8000) ? { selector, x, y, width } : null;
}

function designScript() {
  "use strict";
  // Taken out again, so rules such as :last-child see the design as it was written.
  document.currentScript.remove();
  if (window.parent === window) return;

  const MARK = 24;
  const OUTLINE_GAP = 4;
  const PLACE_MS = 500;
  // Someone else's page: neither its styles nor its layout may touch what is drawn here, or the other way round.
  const HOST_STYLE =
    "all: initial !important; position: fixed !important; inset: 0 !important; display: block !important; " +
    "z-index: 2147483647 !important; pointer-events: none !important";
  const MARK_STYLE =
    `position: absolute; top: 0; left: 0; box-sizing: border-box; min-width: ${MARK}px; height: ${MARK}px; padding: 0 5px; ` +
    "border: 2px solid #ffffff; border-radius: 12px 12px 12px 0; background: #1d1d1d; color: #ffffff; " +
    "box-shadow: 0 0 0 1px #1d1d1d; font: 700 12px/20px system-ui, sans-serif; text-align: center";
  const OUTLINE_STYLE =
    "position: absolute; top: 0; left: 0; display: none; box-sizing: border-box; border: 2px solid #1d1d1d; " +
    "box-shadow: 0 0 0 2px #ffffff, inset 0 0 0 2px #ffffff";
  const SHIELD_STYLE = "position: absolute; inset: 0; pointer-events: auto; cursor: crosshair";
  const POINTABLE = "img, svg, video, canvas, input, select, textarea, button, iframe";

  let host = null;
  let root = null;
  let marks = [];
  let reported = null;
  let placing = null;
  let pointing = null;
  let frameAsked = false;

  const tell = (message) => window.parent.postMessage(message, location.origin);

  function draw(style, text = "") {
    if (host === null) {
      host = document.createElement("plumb-marks");
      host.setAttribute("aria-hidden", "true");
      host.style.cssText = HOST_STYLE;
      root = host.attachShadow({ mode: "closed" });
    }
    const part = document.createElement("div");
    part.style.cssText = style;
    part.textContent = text;
    root.append(part);
    return part;
  }

  function find(selector) {
    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  }

  function placeMarks() {
    const missing = [];
    for (const { n, selector, x, y, part } of marks) {
      const element = find(selector);
      if (element === null) missing.push(n);
      const box = element?.getBoundingClientRect();
      const visible = box !== undefined && (box.width > 0 || box.height > 0);
      part.style.display = visible ? "block" : "none";
      if (!visible) continue;
      // The mark's lower left corner is the place itself, unless that would put it off the page.
      const left = Math.min(box.left + x * box.width, document.documentElement.clientWidth - part.offsetWidth);
      const top = Math.max(box.top + y * box.height - MARK, -window.scrollY);
      part.style.transform = `translate(${left}px, ${top}px)`;
    }
    if (missing.join() === reported) return;
    reported = missing.join();
    tell({ plumb: "pins", missing });
  }

  function setMarks(pins) {
    for (const { part } of marks) part.remove();
    marks = pins.map((pin) => ({ ...pin, part: draw(MARK_STYLE, pin.n) }));
    reported = null;
    refresh();
    clearInterval(placing);
    // A design can show, hide and add things by itself at any time, and says so to nobody.
    if (marks.length > 0) placing = setInterval(refresh, PLACE_MS);
  }

  function aim(element) {
    pointing.target = element;
    const box = element.getBoundingClientRect();
    // Around the element, not over its letters, but inside the window at the sides.
    const left = Math.max(box.left - OUTLINE_GAP, 0);
    const right = Math.min(box.right + OUTLINE_GAP, document.documentElement.clientWidth);
    pointing.outline.style.display = "block";
    pointing.outline.style.width = `${right - left}px`;
    pointing.outline.style.height = `${box.height + 2 * OUTLINE_GAP}px`;
    pointing.outline.style.transform = `translate(${left}px, ${box.top - OUTLINE_GAP}px)`;
  }

  function refresh() {
    if (host !== null && !host.isConnected) document.documentElement.append(host);
    placeMarks();
    if (pointing?.target) aim(pointing.target);
  }

  function selectorOf(element) {
    const steps = [];
    for (let one = element; one !== null; one = one.parentElement) {
      const id = one.getAttribute("id");
      if (id && document.querySelectorAll(`#${CSS.escape(id)}`).length === 1) {
        steps.unshift(`#${CSS.escape(id)}`);
        break;
      }
      const alike = [...(one.parentElement?.children ?? [])].filter((other) => other.localName === one.localName);
      steps.unshift(CSS.escape(one.localName) + (alike.length > 1 ? `:nth-of-type(${alike.indexOf(one) + 1})` : ""));
    }
    return steps.join(" > ");
  }

  // The element's pin, or that of the nearest one around it whose selector is short enough and finds it again.
  function pinAt(element, clientX, clientY) {
    const part = (at, start, size) => (size > 0 ? Math.min(1, Math.max(0, (at - start) / size)) : 0);
    for (let one = element; one !== null; one = one.parentElement) {
      const selector = selectorOf(one);
      if (selector.length >= 500 || find(selector) !== one) continue;
      const box = one.getBoundingClientRect();
      return { selector, x: part(clientX, box.left, box.width), y: part(clientY, box.top, box.height), width: window.innerWidth };
    }
    return null;
  }

  function finish(pin) {
    stopPointing();
    tell({ plumb: "pointed", pin });
  }

  const under = ({ clientX, clientY }) =>
    document.elementsFromPoint(clientX, clientY).find((element) => element !== host) ?? document.documentElement;

  const hasOwnText = (element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.trim() !== "");

  function aimNext(step) {
    const all = [...document.body.querySelectorAll("*")].filter((element) => {
      const { width, height } = element.getBoundingClientRect();
      return width > 0 && height > 0 && (element.matches(POINTABLE) || hasOwnText(element));
    });
    const now = all.indexOf(pointing.target);
    const next = now === -1 ? all.find((element) => element.getBoundingClientRect().bottom > 0) : all[now + step];
    if (!next) return;
    next.scrollIntoView({ block: "nearest", behavior: "instant" });
    aim(next);
  }

  function onKey(event) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (event.key === "Escape") finish(null);
    else if (step) aimNext(step);
    else if (event.key !== "Enter" && event.key !== " ") return;
    else if (pointing.target) {
      const { left, top } = pointing.target.getBoundingClientRect();
      finish(pinAt(pointing.target, left, top));
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function startPointing() {
    if (pointing) return;
    // A sheet over the design takes the pointer, so no link is followed and no button pressed by pointing at it.
    const shield = draw(SHIELD_STYLE);
    pointing = { shield, outline: draw(OUTLINE_STYLE), target: null };
    shield.addEventListener("pointermove", (event) => aim(under(event)));
    shield.addEventListener("click", (event) => {
      event.stopPropagation();
      finish(pinAt(under(event), event.clientX, event.clientY));
    });
    window.addEventListener("keydown", onKey, true);
    refresh();
  }

  function stopPointing() {
    if (!pointing) return;
    pointing.shield.remove();
    pointing.outline.remove();
    pointing = null;
    window.removeEventListener("keydown", onKey, true);
  }

  function onMove() {
    if (frameAsked) return;
    frameAsked = true;
    requestAnimationFrame(() => {
      frameAsked = false;
      tell({ plumb: "scroll", y: window.scrollY });
      refresh();
    });
  }

  window.addEventListener("message", ({ source, data }) => {
    if (source !== window.parent || data === null || typeof data !== "object") return;
    if (data.plumb === "point") data.on === true ? startPointing() : stopPointing();
    if (data.plumb === "pins" && Array.isArray(data.pins)) setMarks(data.pins);
    if (data.plumb === "scroll" && Number.isFinite(data.y) && data.y >= 0) window.scrollTo({ top: data.y, behavior: "instant" });
  });
  window.addEventListener("scroll", onMove, { capture: true, passive: true });
  window.addEventListener("resize", onMove);
  tell({ plumb: "screen", screen: /\/raw\/([^/]+)\.html$/.exec(location.pathname)?.[1] ?? null });
}

const POINTER = `<script>(${designScript})()</script>`;

export function injectPointer(html) {
  const at = [...html.matchAll(/<\/body\s*>/gi)].at(-1)?.index ?? html.length;
  return html.slice(0, at) + POINTER + html.slice(at);
}

function pageScript(readPin) {
  "use strict";
  const POLL_MS = 1500;
  const WAIT_MS = 10_000;
  const START_MS = 300;
  const NAME_KEY = "plumb-name";
  const NAME_LIMIT = 60;
  const VIA = { owner: "owner", agent: "agent" };
  const TROUBLE = {
    invalid: "Not sent: the preview did not accept this name or text.",
    full: "Not sent: there is no room for more comments here.",
    "too-fast": "Not sent: many comments came in during the last minute. Wait a little, then send again.",
    "too-large": "Not sent: the text is too long.",
    gone: "Not done: this comment or screen is no longer there.",
    server: "Not done: the preview had a problem. Try again.",
    offline: "Not done: the preview is not answering. Try again in a moment.",
  };

  const byId = (id) => document.getElementById(id);
  const frame = byId("design");
  const text = byId("text");
  const nameInput = byId("name");
  const pointButton = byId("point");
  const notice = byId("notice");

  let screens = [];
  let screen = new URLSearchParams(location.hash.slice(1)).get("screen");
  let comments = [];
  let revision = null;
  let shown = null;
  let scrollY = 0;
  let restoring = false;
  let started = false;
  let startsAlways = false;
  let draft = null;
  let missing = new Set();
  let pointing = false;
  let name = "";
  let drawn = "";
  let pins = [];
  let sentPins = "";
  let turns = 0;
  let timer;
  const items = new Map();
  const busy = new Set();

  const tellDesign = (message) => frame.contentWindow.postMessage(message, "*");
  const copyOf = (template) => byId(template).content.firstElementChild.cloneNode(true);

  // ---------- talking to the server ----------

  async function send(method, path, body) {
    try {
      const answer = await fetch(path, {
        method,
        headers: body && { "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(WAIT_MS),
      });
      if (answer.ok) return { value: answer.status === 204 ? null : await answer.json() };
      if (answer.status === 404) return { trouble: TROUBLE.gone };
      const { error } = await answer.json().catch(() => ({}));
      return { trouble: TROUBLE[error] ?? TROUBLE.server };
    } catch {
      return { trouble: TROUBLE.offline };
    }
  }

  // Ignores a second press while the first is on its way, so nothing is sent twice.
  async function once(control, work) {
    if (busy.has(control)) return;
    busy.add(control);
    try {
      await work();
    } finally {
      busy.delete(control);
    }
  }

  async function refresh() {
    clearTimeout(timer);
    const turn = (turns += 1);
    let state = null;
    try {
      const answer = await fetch(`api/state?screen=${encodeURIComponent(screen ?? "")}`, { signal: AbortSignal.timeout(WAIT_MS) });
      if (answer.ok) state = await answer.json();
    } catch {
      // Told to the user below, and asked again.
    }
    if (turn !== turns) return;
    const words = state ? "" : "The preview is not answering. It may have been stopped. Trying again.";
    if (byId("offline").textContent !== words) byId("offline").textContent = words;
    timer = setTimeout(refresh, POLL_MS);
    if (state) show(state);
  }

  // ---------- the design ----------

  function show(state) {
    screens = state.screens;
    revision = state.revision;
    const shared = state.release > 0 ? `Reviewers see version ${state.release}.` : "Reviewers see nothing yet.";
    byId("version").textContent = state.role === "owner" ? `Working copy. ${shared}` : revision > 0 ? `Version ${revision}` : "Design preview";
    const next = screens.includes(screen) ? screen : screens.includes("index") ? "index" : (screens[0] ?? null);
    document.body.classList.toggle("empty", next === null);
    if (next !== screen) return openScreen(next);
    showScreens();
    if (screen === null) return;
    comments = state.comments;
    if (shown !== revision) loadDesign();
    draw();
  }

  function showScreens() {
    const list = byId("screens");
    if ([...list.options].map((option) => option.value).join("/") !== screens.join("/")) {
      list.replaceChildren(...screens.map((one) => new Option(one, one)));
    }
    list.value = screen;
    byId("screen-list").hidden = screens.length < 2;
    document.title = screen ? `${screen} - Design preview` : "Design preview";
  }

  function openScreen(next, { loaded = false } = {}) {
    if (pointing) setPointing(false);
    screen = next;
    comments = [];
    draft = null;
    missing = new Set();
    scrollY = 0;
    shown = loaded ? revision : null;
    showScreens();
    draw();
    if (screen === null) return;
    history.replaceState(null, "", `#${new URLSearchParams({ screen })}`);
    refresh();
  }

  // Replaced, not set as the frame's src: that would add a step to the browser's history on every change.
  function loadDesign() {
    shown = revision;
    restoring = true;
    frame.contentWindow.location.replace(new URL(`raw/${encodeURIComponent(screen)}.html`, location.href));
  }

  function designStarted(its) {
    started = true;
    if (!restoring) scrollY = 0;
    // A link inside the design leads to another of its screens; the comments follow.
    if (its !== screen && screens.includes(its)) openScreen(its, { loaded: true });
    if (restoring) tellDesign({ plumb: "scroll", y: scrollY });
    sentPins = "";
    sendPins();
    if (pointing) tellDesign({ plumb: "point", on: true });
  }

  frame.addEventListener("load", () => {
    // Once more: before its pictures arrived the page may have been too short to scroll this far.
    if (restoring) tellDesign({ plumb: "scroll", y: scrollY });
    const ours = restoring;
    restoring = false;
    // The design's word that it started may come just after this event.
    setTimeout(() => {
      if (ours) startsAlways = started;
      else if (startsAlways && !started) {
        notice.textContent = "That link leads out of the design, so the preview did not follow it.";
        loadDesign();
      }
      started = false;
    }, START_MS);
  });

  addEventListener("message", ({ source, data }) => {
    if (source !== frame.contentWindow || data === null || typeof data !== "object") return;
    if (data.plumb === "screen") designStarted(data.screen);
    if (data.plumb === "scroll" && !restoring && Number.isFinite(data.y)) scrollY = Math.max(0, data.y);
    if (data.plumb === "pointed" && pointing) pointed(data.pin);
    if (data.plumb === "pins" && Array.isArray(data.missing)) {
      missing = new Set(data.missing.filter(Number.isInteger));
      draw();
    }
  });

  byId("screens").addEventListener("change", (event) => openScreen(event.target.value));

  function showWidth() {
    byId("stage").classList.toggle("phone", byId("width-phone").checked);
  }
  byId("widths").addEventListener("change", showWidth);

  // ---------- pointing ----------

  function setPointing(on) {
    pointing = on;
    pointButton.textContent = on ? "Cancel pointing" : "Point at something";
    notice.textContent = on ? "Click or tap the part you mean. With a keyboard: arrow keys move, Enter picks, Escape cancels." : "";
    tellDesign({ plumb: "point", on });
    if (on) frame.focus();
  }

  function pointed(value) {
    setPointing(false);
    const pin = readPin(value);
    if (pin) {
      draft = pin;
      draw();
      text.focus();
      return;
    }
    if (value) notice.textContent = "That place could not be marked. Try a part next to it.";
    pointButton.focus();
  }

  pointButton.addEventListener("click", () => setPointing(!pointing));
  addEventListener("keydown", (event) => {
    if (event.key === "Escape" && pointing) pointed(null);
  });
  byId("unpoint").addEventListener("click", () => {
    draft = null;
    draw();
    pointButton.focus();
  });

  // ---------- the comments ----------

  function sendPins() {
    const now = JSON.stringify(pins);
    if (now === sentPins) return;
    sentPins = now;
    tellDesign({ plumb: "pins", pins });
  }

  // Everything from a comment goes in as text. Its date is put through Date, so the title holds no words of theirs.
  function fill(node, { author, via, text: words, at }) {
    const date = new Date(at);
    const known = !Number.isNaN(date.getTime());
    const time = node.querySelector("time");
    node.querySelector(".author").textContent = author;
    node.querySelector(".via").textContent = VIA[via] ?? "";
    time.textContent = known ? date.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
    time.title = known ? date.toLocaleString([], { dateStyle: "full", timeStyle: "short" }) : "";
    node.querySelector(".words").textContent = words;
  }

  function fillItem(node, comment, number) {
    fill(node, comment);
    const mark = node.querySelector(".mark");
    mark.hidden = number === null;
    mark.textContent = number ?? "";
    const lost = node.querySelector(".lost");
    lost.hidden = !missing.has(number);
    lost.textContent = `Place ${number} is no longer on the page`;
    const resolve = node.querySelector("[data-action=resolve]");
    if (resolve) resolve.textContent = comment.resolved ? "Reopen" : "Resolve";
    node.querySelector(".replies").replaceChildren(
      ...comment.replies.map((reply) => {
        const part = copyOf("reply-template");
        fill(part, reply);
        return part;
      }),
    );
  }

  // One element per comment for as long as it is there, so a half-written reply outlives every update.
  function makeItem(id) {
    const node = copyOf("comment-template");
    const at = (selector) => node.querySelector(selector);
    const address = `api/comments/${encodeURIComponent(id)}`;
    const form = at("form");
    const replyButton = at("[data-action=reply]");
    const itemNotice = at(".notice");

    function openReply(open) {
      form.hidden = !open;
      replyButton.setAttribute("aria-expanded", String(open));
      itemNotice.textContent = "";
      (open ? form.elements.reply : replyButton).focus();
    }

    async function change(method, path, body) {
      const { trouble } = await send(method, path, body);
      itemNotice.textContent = trouble ?? "";
      if (trouble) return;
      byId("title").focus();
      await refresh();
    }

    replyButton.addEventListener("click", () => openReply(form.hidden));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      once(form, async () => {
        const words = form.elements.reply.value.trim();
        const author = words && askName("Write your name here first, then send your reply.");
        if (!words) itemNotice.textContent = "Write a reply first.";
        if (!author) return;
        const { trouble } = await send("POST", `${address}/replies`, { author, text: words });
        if (trouble) return void (itemNotice.textContent = trouble);
        form.reset();
        openReply(false);
        await refresh();
      });
    });
    at("[data-action=resolve]")?.addEventListener("click", (event) => {
      const { resolved } = comments.find((comment) => comment.id === id) ?? {};
      once(event.target, () => change("POST", `${address}/resolve`, { resolved: !resolved }));
    });
    const remove = at("[data-action=delete]");
    const askAgain = (asking) => {
      remove.classList.toggle("asking", asking);
      remove.textContent = asking ? "Delete for good?" : "Delete";
    };
    remove?.addEventListener("click", () => {
      if (!remove.classList.contains("asking")) return askAgain(true);
      once(remove, () => change("DELETE", address));
    });
    remove?.addEventListener("blur", () => askAgain(false));
    items.set(id, node);
    return node;
  }

  function arrange(list, nodes) {
    for (const node of [...list.children]) if (!nodes.includes(node)) node.remove();
    nodes.forEach((node, index) => {
      if (list.children[index] !== node) list.insertBefore(node, list.children[index] ?? null);
    });
  }

  function draw() {
    const now = JSON.stringify([screen, comments, draft, [...missing]]);
    if (now === drawn) return;
    drawn = now;
    const open = [];
    const resolved = [];
    pins = [];
    let number = 0;
    for (const comment of comments) {
      const pin = readPin(comment.pin);
      if (pin) number += 1;
      const node = items.get(comment.id) ?? makeItem(comment.id);
      fillItem(node, comment, pin && number);
      (comment.resolved ? resolved : open).push(node);
      if (pin && !comment.resolved) pins.push({ n: number, selector: pin.selector, x: pin.x, y: pin.y });
    }
    for (const id of items.keys()) if (!comments.some((comment) => comment.id === id)) items.delete(id);
    arrange(byId("open"), open);
    arrange(byId("resolved"), resolved);
    byId("none").hidden = comments.length > 0;
    byId("resolved-part").hidden = resolved.length === 0;
    byId("resolved-count").textContent = `${resolved.length} resolved`;

    if (draft) pins.push({ n: number + 1, selector: draft.selector, x: draft.x, y: draft.y });
    byId("place").hidden = draft === null;
    byId("place-mark").textContent = number + 1;
    byId("place-words").textContent = missing.has(number + 1) ? "is no longer on the page" : "is marked in the design";
    sendPins();
  }

  // ---------- writing ----------

  function setName(value) {
    name = value;
    byId("name-field").hidden = name !== "";
    byId("name-line").hidden = name === "";
    byId("name-shown").textContent = name;
  }

  // The name to write under, or "" after asking for it.
  function askName(words) {
    const given = name || nameInput.value.trim();
    if (given === "") {
      notice.textContent = words;
      nameInput.focus();
      return "";
    }
    setName(given);
    try {
      localStorage.setItem(NAME_KEY, given);
    } catch {
      // Storage is off in this browser: the name lasts as long as the page.
    }
    return given;
  }

  byId("change-name").addEventListener("click", () => {
    nameInput.value = name;
    setName("");
    nameInput.focus();
  });

  byId("composer").addEventListener("submit", (event) => {
    event.preventDefault();
    once(event.target, async () => {
      const author = askName("Write your name first.");
      if (!author) return;
      const words = text.value.trim();
      if (!words) {
        notice.textContent = "Write a comment first.";
        return text.focus();
      }
      const { value, trouble } = await send("POST", "api/comments", { screen, author, text: words, pin: draft });
      notice.textContent = trouble ?? "Sent.";
      if (trouble) return;
      text.value = "";
      draft = null;
      await refresh();
      items.get(value.id)?.scrollIntoView({ block: "nearest" });
    });
  });
  text.addEventListener("input", () => {
    if (!pointing) notice.textContent = "";
  });

  byId("skip").addEventListener("click", () => byId("title").focus());

  try {
    setName((localStorage.getItem(NAME_KEY) ?? "").trim().slice(0, NAME_LIMIT));
  } catch {
    // Storage is off in this browser: the name is asked for.
  }
  showWidth();
  refresh();
}

// Greys only, so the page lends the design no colour. Each text pair is above 4.5 to 1 and each edge above 3 to 1.
const STYLE = `
:root {
  color-scheme: light dark;
  --stage: #e6e6e6; --panel: #ffffff; --text: #1d1d1d; --quiet: #5a5a5a; --line: #d2d2d2; --edge: #767676;
}
@media (prefers-color-scheme: dark) {
  :root { --stage: #121212; --panel: #1f1f1f; --text: #ececec; --quiet: #b0b0b0; --line: #3b3b3b; --edge: #8a8a8a; }
}
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
html, body { height: 100%; margin: 0; }
body {
  display: grid; height: 100dvh;
  grid-template: "bar bar" auto "stage panel" minmax(0, 1fr) / minmax(0, 1fr) clamp(18rem, 27vw, 24rem);
  background: var(--stage); color: var(--text);
  font: 0.9375rem/1.45 system-ui, sans-serif; overflow-wrap: anywhere;
}
h1, p, ol { margin: 0; padding: 0; }
ol { list-style: none; }
button, input, select, textarea { font: inherit; color: inherit; }
button, select { min-height: 2.25rem; }
button { padding: 0.25rem 0.75rem; border: 1px solid var(--edge); border-radius: 4px; background: none; cursor: pointer; }
button:hover { border-color: var(--text); }
button[type=submit] { border-color: var(--text); background: var(--text); color: var(--panel); }
button.plain { min-height: 1.75rem; padding: 0; border: 0; color: var(--quiet); text-decoration: underline; text-underline-offset: 0.2em; }
button.plain:hover, button.asking { color: var(--text); }
button.asking { font-weight: 600; }
input:not([type=radio]), textarea, select { border: 1px solid var(--edge); border-radius: 4px; background: var(--panel); padding: 0.375rem 0.5rem; }
input:not([type=radio]), textarea { display: block; width: 100%; font-size: 1rem; }
textarea { resize: vertical; }
input[type=radio] { width: 1rem; height: 1rem; margin: 0; accent-color: var(--text); }
:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }

.bar {
  grid-area: bar; display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 1.5rem; min-height: 3rem; padding: 0.375rem 1rem;
  background: var(--panel); border-bottom: 1px solid var(--line);
}
.bar label, #widths { display: flex; align-items: center; gap: 0.5rem; }
#widths { gap: 1rem; }
#widths label { min-height: 2.25rem; }
#version { margin-left: auto; color: var(--quiet); }
#offline { flex-basis: 100%; font-weight: 600; }
#offline:empty { display: none; }
#skip:not(:focus) { position: absolute; width: 1px; height: 1px; min-height: 0; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); }

#stage { grid-area: stage; display: grid; justify-items: center; min-width: 0; }
#design { display: block; width: 100%; height: 100%; border: 0; background: Canvas; }
.phone #design { width: 390px; max-width: 100%; box-shadow: 0 0 0 1px var(--line); }
#waiting { display: none; align-self: center; max-width: 26rem; padding: 1.5rem; font-size: 1.0625rem; }
.empty { grid-template: "bar" auto "stage" minmax(0, 1fr) / minmax(0, 1fr); }
.empty #waiting { display: block; }
.empty #design, .empty .panel, .empty #skip, .empty #widths { display: none; }

.panel { grid-area: panel; display: flex; flex-direction: column; min-height: 0; background: var(--panel); border-left: 1px solid var(--line); }
#title { padding: 0.75rem 1rem 0; font-size: 1.0625rem; font-weight: 600; }
#composer { padding: 0.5rem 1rem 1rem; border-bottom: 1px solid var(--line); }
#composer label { display: block; margin: 0.375rem 0 0.25rem; }
#composer .row { display: flex; justify-content: space-between; gap: 0.5rem; margin-top: 0.625rem; }
#name-line { color: var(--quiet); }
#place { margin-top: 0.5rem; }
#place button { margin-left: 0.375rem; }
.notice { color: var(--text); font-weight: 600; }
.notice:not(:empty) { margin-top: 0.5rem; }
.thread { flex: 1; min-height: 0; overflow-y: auto; padding: 0 1rem 1rem; }
#none { padding-top: 1rem; color: var(--quiet); }
.comment { padding: 0.875rem 0 0.5rem; }
.comment + .comment { border-top: 1px solid var(--line); }
.author { font-weight: 600; }
.via, time, .lost { color: var(--quiet); }
.via:empty { display: none; }
time { white-space: nowrap; }
.words { white-space: pre-wrap; }
.mark {
  display: inline-block; min-width: 1.375rem; margin-right: 0.375rem; padding: 0 0.3125rem; border-radius: 0.6875rem 0.6875rem 0.6875rem 0;
  background: var(--text); color: var(--panel); font-size: 0.75rem; font-weight: 700; line-height: 1.375rem; text-align: center;
}
.replies > li { margin-top: 0.625rem; padding-left: 1rem; }
.actions { display: flex; gap: 1rem; margin-top: 0.25rem; }
.comment form { margin-top: 0.5rem; }
.comment form button { margin-top: 0.5rem; }
summary { padding: 0.5rem 0; cursor: pointer; }
#resolved-part { border-top: 1px solid var(--line); }

@media (max-width: 699.98px) {
  body { grid-template: "bar" auto "stage" minmax(0, 1fr) "panel" minmax(0, 45dvh) / minmax(0, 1fr); }
  .panel { display: block; overflow-y: auto; border-left: 0; border-top: 1px solid var(--edge); }
  .thread { overflow: visible; }
}
@media (max-width: 479.98px) { #widths { display: none; } }
@media (pointer: coarse) { button, button.plain, select, #widths label, summary { min-height: 2.75rem; } }
`;

const entryMarkup = `<p><span class="mark" hidden></span><bdi class="author"></bdi> <span class="via"></span> <time></time></p>
<p class="words" dir="auto"></p>`;

const OWNER_ACTIONS = `
<button type="button" class="plain" data-action="resolve">Resolve</button>
<button type="button" class="plain" data-action="delete">Delete</button>`;

const WAITING = {
  owner: "There is no screen in the design folder yet. It shows here as soon as there is one.",
  reviewer: "No version has been released yet. It shows here as soon as there is one.",
};

export function framePage({ role, nonce }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Design preview</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<header class="bar">
<button type="button" id="skip">Skip to the comments</button>
<label id="screen-list" hidden>Screen <select id="screens" autocomplete="off"></select></label>
<div id="widths" role="radiogroup" aria-label="Width of the design">
<label><input type="radio" name="width" id="width-full" autocomplete="off" checked> Full width</label>
<label><input type="radio" name="width" id="width-phone" autocomplete="off"> Phone, 390 px</label>
</div>
<p id="version"></p>
<p id="offline" role="status"></p>
</header>
<main id="stage">
<iframe id="design" title="The design" sandbox="allow-scripts allow-forms"></iframe>
<p id="waiting">${WAITING[role]}</p>
</main>
<aside class="panel" aria-labelledby="title">
<h1 id="title" tabindex="-1">Comments</h1>
<form id="composer" novalidate>
<div id="name-field"><label for="name">Your name</label><input id="name" maxlength="60" autocomplete="name"></div>
<p id="name-line" hidden>Writing as <bdi id="name-shown"></bdi> <button type="button" class="plain" id="change-name">Change name</button></p>
<label for="text">Your comment</label><textarea id="text" rows="3" maxlength="2000" dir="auto"></textarea>
<p id="place" hidden><span class="mark" id="place-mark"></span><span id="place-words"></span> <button type="button" class="plain" id="unpoint">Remove</button></p>
<div class="row"><button type="button" id="point">Point at something</button><button type="submit">Send</button></div>
<p class="notice" id="notice" role="status"></p>
</form>
<div class="thread">
<p id="none">No comments yet. Say what you think of the design, or point at the part you mean.</p>
<ol id="open"></ol>
<details id="resolved-part" hidden><summary id="resolved-count"></summary><ol id="resolved"></ol></details>
</div>
</aside>
<template id="comment-template"><li class="comment">
${entryMarkup}
<p class="lost" hidden></p>
<ol class="replies"></ol>
<div class="actions"><button type="button" class="plain" data-action="reply" aria-expanded="false">Reply</button>${role === "owner" ? OWNER_ACTIONS : ""}</div>
<form novalidate hidden><label>Your reply<textarea name="reply" rows="2" maxlength="2000" dir="auto"></textarea></label><button type="submit">Send reply</button></form>
<p class="notice" role="status"></p>
</li></template>
<template id="reply-template"><li>${entryMarkup}</li></template>
<script nonce="${nonce}">(${pageScript})(${readPin})</script>
</body>
</html>
`;
}
