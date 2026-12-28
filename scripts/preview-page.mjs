// The page around a design in the preview: the design in a sandboxed frame and the comments beside it. The script it
// puts into the design is in preview-pointer.mjs, with the messages the two send each other.
import { readMoment } from "./comment-rules.mjs";

export { injectPointer } from "./preview-pointer.mjs";

export function FRAME_CSP(nonce) {
  return (
    `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; ` +
    // The design can read the address of the page around it from its own and give it to a site that would frame it.
    "frame-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
  );
}

// A pin the server will accept, or null. It comes from the design, whose own scripts could send anything.
export function readPin(value) {
  const { selector, x, y, width } = value ?? {};
  const within = (number, min, max) => Number.isFinite(number) && number >= min && number <= max;
  if (typeof selector !== "string" || selector === "" || selector.length >= 500) return null;
  return within(x, 0, 1) && within(y, 0, 1) && within(width, 100, 8000) ? { selector, x, y, width } : null;
}

// Sent to the browser as its own source, like readPin and readMoment, so none of them uses anything else from here.
function pageScript(readPin, readMoment) {
  "use strict";
  // Hosted, every look counts toward the account's free 100,000 requests a day.
  const hosted = document.body.hasAttribute("data-hosted");
  const POLL_MS = hosted ? 15_000 : 1500;
  // A silence this long is taken for the end of the preview. It is still asked for, less often.
  const ENDED_MS = 10_000;
  const ENDED_POLL_MS = hosted ? 15_000 : 5000;
  const WAIT_MS = 10_000;
  // How long a message already on its way may take, however busy the design is.
  const MESSAGE_MS = 1000;
  const NAME_KEY = "plumb-name";
  const NAME_LIMIT = 60;
  const PAGE_KEY = "plumb-page";
  const VIA = { owner: "owner", agent: "agent" };
  const TROUBLE = {
    invalid: "Not sent: the preview did not accept this name or text.",
    full: "Not sent: there is no room for more comments here.",
    "too-fast": "Not sent: many comments came in during the last minute. Wait a little, then send again.",
    "too-large": "Not sent: the text is too long.",
    gone: "Not done: this comment or screen is no longer there.",
    server: "Not done: the preview had a problem. Try again.",
    offline: "Not done: the preview is not answering. Try again in a moment.",
    "hosted-offline": "Not done: the hosted preview cannot be reached. Check your connection, then try again.",
  };

  const byId = (id) => document.getElementById(id);
  const frame = byId("design");
  const text = byId("text");
  const nameInput = byId("name");
  const pointButton = byId("point");
  const notice = byId("notice");

  let screens = [];
  const asked = new URLSearchParams(location.hash.slice(1));
  let screen = asked.get("screen");
  // The comment whose moment alone is shown, for a screenshot of it (preview.mjs look).
  const look = asked.get("look");
  let looked = look === null;
  let comments = [];
  let run = null;
  let revision = null;
  let silentSince = null;
  let shown = null;
  let scrollY = 0;
  let restoring = false;
  // Counts the designs loaded into the frame, so that a word from the one before is not taken for this one's.
  let loads = 0;
  let spoke = false;
  let loaded = false;
  let checking = null;
  let putBack = "";
  let draft = null;
  // The moment of the comment being written: of the press when it points at a place, else of its first letter.
  let pressed = null;
  let written = null;
  // Who waits for a moment, by the number it was asked for with: a busy design answers late.
  const askers = new Map();
  let asks = 0;
  // The comment whose moment is shown, and the older releases that can show one.
  let held = null;
  let releases = [];
  let before = 0;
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
    let gone = false;
    try {
      const answer = await fetch(`api/state?screen=${encodeURIComponent(screen ?? "")}`, { signal: AbortSignal.timeout(WAIT_MS) });
      if (answer.ok) state = await answer.json();
      gone = answer.status === 404;
    } catch {
      // Told to the user below, and asked again.
    }
    if (turn !== turns) return;
    silentSince = state ? null : (silentSince ?? Date.now());
    // A hosted preview outlives a silence: only its own word or a missing address is its end.
    const removed = hosted ? gone : !state && Date.now() - silentSince >= ENDED_MS;
    const ended = removed || state?.ended === true;
    say("offline", ended ? "" : state ? meetPage(state.page) : byId("offline").dataset.words);
    // Covered and not taken away: a half-written comment is still there when the preview comes back.
    document.body.classList.toggle("ended", ended);
    say("ended-words", removed ? byId("ended").dataset.words : ended ? byId("ended").dataset.next : "");
    if (!hosted || !document.hidden) timer = setTimeout(refresh, ended ? ENDED_POLL_MS : POLL_MS);
    if (state && !ended) show(state);
  }

  // A tab stays open when Plumb is updated, and would go on with the page of the version before. Returns what to say.
  function meetPage(page) {
    if (page === undefined || page === document.body.dataset.page) return "";
    const writing = pointing || draft !== null || busy.size > 0 || [...document.querySelectorAll("textarea")].some(({ value }) => value.trim() !== "");
    if (writing) return "The preview was updated. This page reloads when your text is sent.";
    try {
      // Once for each page: a copy kept on the way here would be the old one again, without end.
      if (sessionStorage.getItem(PAGE_KEY) !== page) {
        sessionStorage.setItem(PAGE_KEY, page);
        location.reload();
      }
    } catch {
      // Storage is off in this browser, so nothing would stop a second time: the user reloads it.
    }
    return "The preview was updated. Reload this page to get the new one.";
  }

  // Set only when it changes, or a screen reader would say it at every look.
  function say(id, words) {
    if (byId(id).textContent !== words) byId(id).textContent = words;
  }

  // ---------- the design ----------

  function show(state) {
    screens = state.screens;
    revision = state.revision;
    if (run !== state.run) {
      run = state.run;
      shown = null;
      putBack = "";
    }
    const shared = state.release > 0 ? `Reviewers see version ${state.release}.` : "Reviewers see nothing yet.";
    byId("version").textContent = state.role === "owner" && !hosted ? `Working copy. ${shared}` : revision > 0 ? `Version ${revision}` : "Design preview";
    // A picture may be of a screen that only an older release still has.
    const kept = look !== null && (state.releases ?? []).length > 0;
    const next = kept || screens.includes(screen) ? screen : screens.includes("index") ? "index" : (screens[0] ?? null);
    document.body.classList.toggle("empty", next === null);
    if (next !== screen) return openScreen(next);
    showScreens();
    if (screen === null) return;
    comments = state.comments;
    releases = state.releases ?? [];
    if (!looked) {
      looked = true;
      const found = comments.find(({ id }) => id === look);
      if (found) return showMoment(found, { now: asked.has("now") });
    }
    if (held && !comments.some(({ id }) => id === held.id)) return leaveMoment();
    // An older release does not change.
    if (shown !== revision && !held?.release) loadDesign();
    tellMoment();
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
    draft = pressed = written = null;
    holdMoment(null);
    missing = new Set();
    scrollY = 0;
    shown = loaded ? revision : null;
    showScreens();
    draw();
    if (screen === null) {
      spoke = false;
      return;
    }
    history.replaceState(null, "", `#${new URLSearchParams({ screen })}`);
    refresh();
  }

  // Replaced, not set as the frame's src: that would add a step to the browser's history on every change.
  function loadDesign() {
    shown = revision;
    loads += 1;
    restoring = true;
    // It was of the version before.
    pressed = written = null;
    spoke = false;
    loaded = false;
    delete document.body.dataset.shown;
    stopChecking();
    showDesign(true);
    const files = held?.release ? `released/${held.release}/raw/` : frame.dataset.files;
    frame.contentWindow.location.replace(new URL(`${files}${encodeURIComponent(screen)}.html`, location.href));
  }

  function stopChecking() {
    clearTimeout(checking);
    checking = null;
  }

  function showDesign(there) {
    frame.hidden = !there;
    byId("left").hidden = there;
  }

  // Once per version: a design that leaves by itself would otherwise be fetched again without end, in every open tab.
  function designLeft() {
    const version = `${screen}/${held?.release ?? ""}/${revision}`;
    if (pointing) setPointing(false);
    if (putBack === version) {
      notice.textContent = "";
      return showDesign(false);
    }
    putBack = version;
    loadDesign();
    notice.textContent = "That page is not part of the preview, so the design was put back.";
  }

  // Back to where the page was, or to the moment that is shown. `last`: all of the design is there now.
  function place(last = false) {
    if (held) tellDesign({ plumb: "show", moment: held.moment, selector: held.selector, last, turn: loads });
    else if (restoring) tellDesign({ plumb: "scroll", y: scrollY });
  }

  function designStarted(its) {
    spoke = true;
    if (!restoring) scrollY = 0;
    // A link inside the design leads to another of its screens; the comments follow. From an older release it leads to
    // the design as it is.
    if (its !== screen && screens.includes(its)) openScreen(its, { loaded: !held?.release });
    place();
    sentPins = "";
    sendPins();
    if (pointing) tellDesign({ plumb: "point", on: true });
  }

  frame.addEventListener("load", () => {
    // Once more: before its pictures arrived the page may have been too short to scroll this far.
    place(true);
    restoring = false;
    sentPins = "";
    sendPins();
    // A design says "loaded" before the frame reports its load. If it spoke before and this document never says so,
    // the frame has left. No answer is asked for: a busy design gives one late.
    stopChecking();
    if (loaded) return void (loaded = false);
    checking = setTimeout(() => {
      checking = null;
      if (spoke) designLeft();
    }, MESSAGE_MS);
  });
  byId("again").addEventListener("click", loadDesign);

  addEventListener("message", ({ source, data }) => {
    if (source !== frame.contentWindow || data === null || typeof data !== "object") return;
    if (data.plumb === "screen") designStarted(data.screen);
    // It may arrive just after the load it belongs to.
    if (data.plumb === "loaded") checking === null ? (loaded = true) : stopChecking();
    if (data.plumb === "scroll" && !restoring && Number.isFinite(data.y)) scrollY = Math.max(0, data.y);
    if (data.plumb === "pointed" && pointing) pointed(data.pin, data.moment);
    if (data.plumb === "saved") askers.get(data.ask)?.(readMoment(data.moment));
    // Whoever takes a picture of the moment waits for this.
    if (data.plumb === "shown" && held && data.turn === loads) document.body.dataset.shown = data.whole === true ? "whole" : "partly";
    if (data.plumb === "pins" && Array.isArray(data.missing)) {
      // Only the design answers, so it is there after all.
      if (frame.hidden) showDesign(true);
      missing = new Set(data.missing.filter(Number.isInteger));
      draw();
    }
  });

  byId("screens").addEventListener("change", (event) => openScreen(event.target.value));

  function showWidth() {
    byId("stage").classList.toggle("phone", byId("width-phone").checked);
  }
  byId("widths").addEventListener("change", () => {
    showWidth();
    if (held) leaveMoment();
  });

  // ---------- the moment a comment was written in ----------

  // The design's moment now, or null when it is too busy to say.
  function askMoment() {
    asks += 1;
    const ask = asks;
    return new Promise((done) => {
      askers.set(ask, done);
      setTimeout(done, MESSAGE_MS, null);
      tellDesign({ plumb: "save", ask });
    }).finally(() => askers.delete(ask));
  }

  function holdMoment(next) {
    held = next;
    document.body.classList.toggle("held", held !== null);
    byId("moment").hidden = held === null || look !== null;
    tellMoment();
    fit();
  }

  // Whose moment is shown and in which version. Said again as versions come and go while it is.
  function tellMoment() {
    if (held === null) return;
    const { author, number, release, moment } = held;
    const kept = releases.includes(number);
    const size = `in a window of ${Math.round(moment.width)} × ${Math.round(moment.height)}.`;
    let words = `, shown in ${hosted ? `version ${revision}` : "the design as it is now"}.`;
    if (release || (hosted && number === revision)) words = ` in version ${number}, ${size}`;
    else if (kept) words = ` in version ${number}, shown in the design as it is now.`;
    else if (number !== null) words += ` Version ${number} is no longer ${hosted ? "online" : "kept"}.`;
    say("moment-author", author);
    say("moment-rest", words);
    byId("other-version").hidden = !kept;
    say("other-version", release ? "Show it in the design as it is now" : `Show it in version ${number}`);
  }

  // The writer's window at its own size, made smaller as a picture so that all of it is in view.
  function fit() {
    const { width, height, dark } = held?.moment ?? {};
    const room = byId("window");
    const scale = held && look === null ? Math.min(1, room.clientWidth / width, room.clientHeight / height) : 1;
    Object.assign(frame.style, held
      ? {
          width: `${width}px`, height: `${height}px`, transform: `scale(${scale})`, colorScheme: dark ? "dark" : "light",
          marginLeft: look === null ? `${Math.max(0, (room.clientWidth - width * scale) / 2)}px` : "0",
        }
      : { width: "", height: "", transform: "", colorScheme: "", marginLeft: "" });
  }
  new ResizeObserver(fit).observe(byId("window"));

  // In the release it was written on when that is kept, unless asked for the design as it is now.
  function showMoment({ id, author, seen, pin, moment: saved }, { now = false } = {}) {
    const moment = readMoment(saved);
    if (moment === null) return;
    const number = seen.kind === "release" && Number.isInteger(seen.number) ? seen.number : null;
    if (held === null) before = scrollY;
    if (pointing) setPointing(false);
    holdMoment({ id, author, number, release: !now && releases.includes(number) ? number : null, moment, selector: readPin(pin)?.selector ?? null });
    loadDesign();
    draw();
  }

  function leaveMoment() {
    holdMoment(null);
    scrollY = before;
    loadDesign();
    draw();
  }

  byId("other-version").addEventListener("click", () => {
    const comment = comments.find(({ id }) => id === held?.id);
    if (comment) showMoment(comment, { now: held.release !== null });
  });
  byId("leave").addEventListener("click", () => {
    const { id } = held;
    leaveMoment();
    (items.get(id)?.querySelector("[data-action=view]") ?? byId("title")).focus();
  });

  // ---------- pointing ----------

  function setPointing(on) {
    pointing = on;
    pointButton.textContent = on ? "Cancel pointing" : "Point at something";
    notice.textContent = on ? "Click or tap the part you mean. With a keyboard: arrow keys move, Enter picks, Escape cancels." : "";
    tellDesign({ plumb: "point", on });
    if (on) frame.focus();
  }

  function pointed(value, moment) {
    setPointing(false);
    const pin = readPin(value);
    if (pin) {
      draft = pin;
      pressed = readMoment(moment);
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
    pressed = null;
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
    // An older release may be without it, which says nothing about the design.
    lost.hidden = !missing.has(number) || Boolean(held?.release);
    lost.textContent = `Place ${number} is no longer on the page`;
    const resolve = node.querySelector("[data-action=resolve]");
    if (resolve) {
      resolve.textContent = comment.resolved ? "Reopen" : "Resolve";
      const view = node.querySelector("[data-action=view]");
      view.hidden = readMoment(comment.moment) === null;
      view.setAttribute("aria-pressed", String(held?.id === comment.id));
      node.classList.toggle("has-view", !view.hidden);
    }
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
    items.set(id, node);
    const at = (selector) => node.querySelector(selector);
    // A reviewer's page has no such controls.
    if (at(".actions") === null) return node;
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

    const showView = () => {
      const comment = comments.find((one) => one.id === id);
      if (comment) showMoment(comment);
    };
    at("[data-action=view]").addEventListener("click", () => (held?.id === id ? leaveMoment() : showView()));
    // The same for the pointer, unless it is selecting the words.
    at(".words").addEventListener("click", () => {
      if (held?.id !== id && getSelection().isCollapsed) showView();
    });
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
        // A reply reopens a resolved comment, and moving it to the open ones drops the focus.
        if (document.activeElement === document.body) replyButton.focus();
      });
    });
    at("[data-action=resolve]").addEventListener("click", (event) => {
      const { resolved } = comments.find((comment) => comment.id === id) ?? {};
      once(event.target, () => change("POST", `${address}/resolve`, { resolved: !resolved }));
    });
    const remove = at("[data-action=delete]");
    const askAgain = (asking) => {
      remove.classList.toggle("asking", asking);
      remove.textContent = asking ? "Delete for good?" : "Delete";
    };
    remove.addEventListener("click", () => {
      if (!remove.classList.contains("asking")) return askAgain(true);
      once(remove, () => change("DELETE", address));
    });
    remove.addEventListener("blur", () => askAgain(false));
    return node;
  }

  function arrange(list, nodes) {
    for (const node of [...list.children]) if (!nodes.includes(node)) node.remove();
    nodes.forEach((node, index) => {
      if (list.children[index] !== node) list.insertBefore(node, list.children[index] ?? null);
    });
  }

  function draw() {
    const now = JSON.stringify([screen, comments, draft, [...missing], held?.id, held?.release]);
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
      if (pin && (look === null ? !comment.resolved : comment.id === held?.id)) pins.push({ n: number, selector: pin.selector, x: pin.x, y: pin.y });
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
      // Put down before anything is waited for, since another screen may be open by then. The release is left out for the
      // design as it is, which the server knows the number of.
      const about = { screen, author, text: words, pin: draft, release: held?.release ?? undefined };
      const moment = pressed ?? (await written) ?? (screen === about.screen ? await askMoment() : null);
      const { value, trouble } = await send("POST", "api/comments", { ...about, moment });
      notice.textContent = trouble ?? "Sent.";
      if (trouble) return;
      text.value = "";
      draft = null;
      pressed = written = null;
      await refresh();
      items.get(value.id)?.scrollIntoView({ block: "nearest" });
    });
  });
  text.addEventListener("input", () => {
    if (!pointing) notice.textContent = "";
    // The page moves on while people write.
    if (text.value.trim() === "") written = null;
    else written ??= askMoment();
  });

  if (hosted) {
    document.addEventListener("visibilitychange", () => (document.hidden ? clearTimeout(timer) : refresh()));
  }

  byId("skip").addEventListener("click", () => byId("title").focus());

  try {
    setName((localStorage.getItem(NAME_KEY) ?? "").trim().slice(0, NAME_LIMIT));
  } catch {
    // Storage is off in this browser: the name is asked for.
  }
  document.body.classList.toggle("bare", look !== null);
  showWidth();
  refresh();
}

// Always dark, and greys only, so the page lends the design no colour. Every text and edge is above 4.5 to 1.
const STYLE = `
:root {
  color-scheme: dark;
  --stage: #121212; --panel: #1f1f1f; --text: #ececec; --quiet: #b0b0b0; --line: #3b3b3b; --edge: #8a8a8a;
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
/* The design's window scrollbar gets the same greys from preview-pointer.mjs. */
.panel, .thread, textarea { scrollbar-color: var(--edge) var(--panel); scrollbar-width: thin; }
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
  background: var(--panel); border-bottom: 1px solid var(--edge);
}
.bar label, #widths { display: flex; align-items: center; gap: 0.5rem; }
#widths { gap: 1rem; }
#widths label { min-height: 2.25rem; }
#version { margin-left: auto; color: var(--quiet); }
#offline { flex-basis: 100%; font-weight: 600; }
#offline:empty { display: none; }
#skip:not(:focus) { position: absolute; width: 1px; height: 1px; min-height: 0; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); }

#stage { grid-area: stage; display: grid; grid-template: auto minmax(0, 1fr) / minmax(0, 1fr); min-width: 0; }
#window { grid-row: 2; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); justify-items: center; overflow: hidden; }
/* A browser tells the design the colour scheme of its frame, so the page's own must not be inherited here. */
#design { display: block; width: 100%; height: 100%; border: 0; color-scheme: normal; background: Canvas; }
#design:focus-visible { outline-offset: -2px; }
.phone #design { width: 390px; max-width: 100%; box-shadow: 0 0 0 1px var(--edge); }
.held #window { place-items: start; }
.held #design { max-width: none; transform-origin: 0 0; box-shadow: 0 0 0 1px var(--edge); }
#moment { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 1rem; padding: 0.375rem 1rem; background: var(--panel); border-bottom: 1px solid var(--edge); }
#moment p { margin-right: auto; }
/* Only the design, for a screenshot. */
.bare { grid-template: "stage" minmax(0, 1fr) / minmax(0, 1fr); }
.bare .bar, .bare .panel { display: none; }
.bare #design { box-shadow: none; }
#waiting, #left { align-self: center; max-width: 26rem; padding: 1.5rem; font-size: 1.0625rem; }
#waiting { display: none; }
#again { margin-top: 1rem; font-size: 0.9375rem; }
.empty { grid-template: "bar" auto "stage" minmax(0, 1fr) / minmax(0, 1fr); }
.empty #waiting { display: block; }
.empty #design, .empty #left, .empty .panel, .empty #skip, .empty #widths { display: none; }

#ended { position: fixed; inset: 0; display: grid; place-content: center; padding: 1.5rem; font-size: 1.25rem; pointer-events: none; }
#ended-words { max-width: 30rem; }
.ended > * { visibility: hidden; }
.ended #ended { visibility: visible; background: var(--stage); pointer-events: auto; }

.panel { grid-area: panel; display: flex; flex-direction: column; min-height: 0; background: var(--panel); border-left: 1px solid var(--edge); }
#title { padding: 0.75rem 1rem 0; font-size: 1.0625rem; font-weight: 600; }
#composer { padding: 0.5rem 1rem 1rem; border-bottom: 1px solid var(--line); }
#composer label { display: block; margin: 0.375rem 0 0.25rem; }
#composer .row { display: flex; justify-content: space-between; gap: 0.5rem; margin-top: 0.625rem; }
#name-line, #view-note { color: var(--quiet); }
#view-note { margin-top: 0.375rem; font-size: 0.875rem; }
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
.has-view > .words { cursor: pointer; }
.mark {
  display: inline-block; min-width: 1.375rem; margin-right: 0.375rem; padding: 0 0.3125rem; border-radius: 0.6875rem 0.6875rem 0.6875rem 0;
  background: var(--text); color: var(--panel); font-size: 0.75rem; font-weight: 700; line-height: 1.375rem; text-align: center;
}
.replies > li { margin-top: 0.625rem; padding-left: 1rem; }
.actions { display: flex; flex-wrap: wrap; gap: 0 1rem; margin-top: 0.25rem; }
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

// The owner's alone (owner decision, 2026-12-26): a reviewer writes comments and does nothing to those already there.
const OWNER_ACTIONS = `
<div class="actions"><button type="button" class="plain" data-action="view" aria-pressed="false" hidden>Show view</button>
<button type="button" class="plain" data-action="reply" aria-expanded="false">Reply</button>
<button type="button" class="plain" data-action="resolve">Resolve</button>
<button type="button" class="plain" data-action="delete">Delete</button></div>
<form novalidate hidden><label>Your reply<textarea name="reply" rows="2" maxlength="2000" dir="auto"></textarea></label><button type="submit">Send reply</button></form>
<p class="notice" role="status"></p>`;

const WAITING = {
  owner: "There is no screen in the design folder yet. It shows here as soon as there is one.",
  reviewer: "No version has been released yet. It shows here as soon as there is one.",
};

// A reviewer's address is a new one for every share, so their page cannot show the next preview.
const ENDED = {
  owner: "For now, this preview is completed. If a new one is needed for review, it'll show up here.",
  reviewer: "For now, this preview is completed. If a new one is needed for review, you'll get a new link.",
};

const OFFLINE = {
  local: "The preview is not answering. It may have been stopped. Trying again.",
  hosted: "The preview cannot be reached. Check your connection. Trying again.",
};

// Changes with anything the page is made of, so that an open page can tell that its server now makes another.
export function pageStamp({ role, hosted = false }) {
  let hash = 0x811c9dc5;
  for (const letter of pageText({ role, hosted, nonce: "", files: "", stamp: "" })) hash = Math.imul(hash ^ letter.codePointAt(0), 0x01000193);
  return (hash >>> 0).toString(36);
}

// `files` is where the design's own files are: beside the page, or at an address of their own when hosted, since a design
// can read its address and must not learn the host's.
export function framePage({ role, nonce, files = "raw/", hosted = false }) {
  return pageText({ role, nonce, files, hosted, stamp: pageStamp({ role, hosted }) });
}

function pageText({ role, nonce, files, hosted, stamp }) {
  // The address of a hosted preview stays until the preview is removed, and then it is gone for the host as well.
  const words = hosted ? ENDED.reviewer : ENDED[role];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Design preview</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body data-page="${stamp}"${hosted ? " data-hosted" : ""}>
<header class="bar">
<button type="button" id="skip">Skip to the comments</button>
<label id="screen-list" hidden>Screen <select id="screens" autocomplete="off"></select></label>
<div id="widths" role="radiogroup" aria-label="Width of the design">
<label><input type="radio" name="width" id="width-full" autocomplete="off" checked> Full width</label>
<label><input type="radio" name="width" id="width-phone" autocomplete="off"> Phone, 390 px</label>
</div>
<p id="version"></p>
<p id="offline" role="status" data-words="${hosted ? OFFLINE.hosted : OFFLINE.local}"></p>
</header>
<main id="stage">
<div id="moment" hidden>
<p role="status">What <bdi id="moment-author"></bdi> saw<span id="moment-rest"></span></p>
<button type="button" id="other-version"></button>
<button type="button" id="leave">Back to the design</button>
</div>
<div id="window">
<iframe id="design" title="The design" data-files="${files}" sandbox="allow-scripts allow-forms"></iframe>
<p id="waiting">${WAITING[role]}</p>
<div id="left" hidden>
<p>The design went to a page that is not part of the preview again, so it was not put back. If nobody followed a link, the design does this by itself.</p>
<button type="button" id="again">Show the design again</button>
</div>
</div>
</main>
<aside class="panel" aria-labelledby="title">
<h1 id="title" tabindex="-1">Comments</h1>
<form id="composer" novalidate>
<div id="name-field"><label for="name">Your name</label><input id="name" maxlength="60" autocomplete="name"></div>
<p id="name-line" hidden>Writing as <bdi id="name-shown"></bdi> <button type="button" class="plain" id="change-name">Change name</button></p>
<label for="text">Your comment</label><textarea id="text" rows="3" maxlength="2000" dir="auto" aria-describedby="view-note"></textarea>
<p id="view-note">Your view of the page at this moment is saved with the comment.</p>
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
<div id="ended" role="status" data-words="${words}" data-next="${ENDED.owner}"><p id="ended-words"></p></div>
<template id="comment-template"><li class="comment">
${entryMarkup}
<p class="lost" hidden></p>
<ol class="replies"></ol>${role === "owner" ? OWNER_ACTIONS : ""}
</li></template>
<template id="reply-template"><li>${entryMarkup}</li></template>
<script nonce="${nonce}">(${pageScript})(${readPin}, ${readMoment})</script>
</body>
</html>
`;
}
