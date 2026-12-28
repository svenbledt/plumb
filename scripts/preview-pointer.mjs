// The small script put into a design shown in the preview: it finds and marks the places comments point at, and takes
// and puts back the moment a comment was written in (docs/2026-12-28-comment-moment.md).
//
// It and the page around the design (preview-page.mjs) talk by postMessage only, in objects with a `plumb` field:
//   page to design:  scroll { y }, pins { pins: [{ n, selector, x, y }] }, point { on }, save {},
//                    show { moment, selector } to go to a moment and stay there until the design is loaded anew
//   design to page:  screen { screen } once it runs, loaded {} at its load event, scroll { y }, pins { missing: [n] }
//                    in answer to every pins and whenever it changes, pointed { pin, moment }, where a pin of null
//                    means the user gave up pointing, saved { moment } in answer to save
// A design that draws its own frames answers the events plumb:save and plumb:show on its window.

// Sent to the browser as its own source, so it uses nothing from outside itself.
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
  // The host's own backdrop is out of reach of its style attribute, but not of the design's ::backdrop rules. Between
  // two !important rules the one inside the shadow root wins.
  const BACKDROP_RULE = ":host::backdrop { display: none !important }";
  const MARK_STYLE =
    `position: absolute; top: 0; left: 0; box-sizing: border-box; min-width: ${MARK}px; height: ${MARK}px; padding: 0 5px; ` +
    "border: 2px solid #ffffff; border-radius: 12px 12px 12px 0; background: #1d1d1d; color: #ffffff; " +
    "box-shadow: 0 0 0 1px #1d1d1d; font: 700 12px/20px system-ui, sans-serif; text-align: center";
  const OUTLINE_STYLE =
    "position: absolute; top: 0; left: 0; display: none; box-sizing: border-box; border: 2px solid #1d1d1d; " +
    "box-shadow: 0 0 0 2px #ffffff, inset 0 0 0 2px #ffffff";
  const SHIELD_STYLE = "position: absolute; inset: 0; pointer-events: auto; cursor: crosshair";
  const POINTER_EVENTS =
    ["pointermove", "pointerdown", "mousedown", "gotpointercapture", "pointerup", "mouseup", "lostpointercapture", "click"];
  // The greys of the page around the design (STYLE in preview-page.mjs), for the window's scrollbar only: it stands
  // between the two. No weight, so any rule of the design's wins, and no width, which would change its layout.
  const SCROLLBAR_RULES = ":where(html) { scrollbar-color: #8a8a8a #1f1f1f } :where(html) > * { scrollbar-color: auto }";
  const POINTABLE = "img, svg, video, canvas, input, select, textarea, button, iframe";
  // What readMoment in comment-rules.mjs takes.
  const MOMENT_BYTES = 8192;
  const STATE_BYTES = 4000;
  const MOST = { scrolled: 20, animations: 100, media: 20 };
  // How long a page may take to grow as tall as it was.
  const REACH_MS = 5000;

  let host = null;
  let root = null;
  let above = [];
  let marks = [];
  let reported = null;
  let pointing = null;
  let frameAsked = false;
  let held = null;

  const tell = (message) => window.parent.postMessage(message, location.origin);

  // A design that styles its scrollbar in either way is shown with that; a scrollbar-color would switch off the older one.
  function hasOwnScrollbar() {
    const { scrollbarColor = "auto", scrollbarWidth = "auto" } = getComputedStyle(document.documentElement);
    if (scrollbarColor !== "auto" || scrollbarWidth !== "auto") return true;
    return ["", "-thumb", "-track"].some((part) => {
      const { width, display, backgroundColor, backgroundImage } = getComputedStyle(document.documentElement, `::-webkit-scrollbar${part}`);
      // All empty in a browser without these parts.
      return width !== "" && (width !== "auto" || display === "none" || backgroundColor !== "rgba(0, 0, 0, 0)" || backgroundImage !== "none");
    });
  }

  function adopt(rules) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(rules);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }

  function draw(style, text = "") {
    if (host === null) {
      host = document.createElement("plumb-marks");
      host.setAttribute("aria-hidden", "true");
      host.setAttribute("popover", "manual");
      host.style.cssText = HOST_STYLE;
      root = host.attachShadow({ mode: "closed" });
      // Not a style element, which the design's own policy could forbid.
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(BACKDROP_RULE);
      root.adoptedStyleSheets = [sheet];
      // A design can show, hide and add things by itself at any time, and says so to nobody.
      setInterval(refresh, PLACE_MS);
    }
    const part = document.createElement("div");
    part.style.cssText = style;
    part.textContent = text;
    root.append(part);
    return part;
  }

  // An open dialog or popover is above everything else. Showing the host after it puts the host above it in turn.
  function raise() {
    if (!host.showPopover) return;
    const now = [...document.querySelectorAll(":modal, :popover-open")].filter((element) => element !== host);
    if (now.length === above.length && now.every((element, index) => element === above[index])) return;
    above = now;
    if (host.matches(":popover-open")) host.hidePopover();
    if (above.length > 0) host.showPopover();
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
    if (host !== null) {
      if (!host.isConnected) document.documentElement.append(host);
      raise();
    }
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

  // The element's selector, or null when it is too long to keep or does not find the element again.
  function nameOf(element) {
    const selector = selectorOf(element);
    return selector.length < 500 && find(selector) === element ? selector : null;
  }

  // The element's pin, or that of the nearest one around it that has a selector.
  function pinAt(element, clientX, clientY) {
    const part = (at, start, size) => (size > 0 ? Math.min(1, Math.max(0, (at - start) / size)) : 0);
    for (let one = element; one !== null; one = one.parentElement) {
      const selector = nameOf(one);
      if (selector === null) continue;
      const box = one.getBoundingClientRect();
      return { selector, x: part(clientX, box.left, box.width), y: part(clientY, box.top, box.height), width: window.innerWidth };
    }
    return null;
  }

  // ---------- the moment a comment is written in ----------

  const announce = (type, detail) => window.dispatchEvent(new CustomEvent(`plumb:${type}`, { detail }));
  const bytesOf = (text) => new TextEncoder().encode(text).length;

  function inWindow(element) {
    const { top, right, bottom, left, width, height } = element.getBoundingClientRect();
    return width + height > 0 && bottom > 0 && right > 0 && top < window.innerHeight && left < window.innerWidth;
  }

  // What the design says of itself, as JSON text, or null.
  function ownState() {
    const detail = { state: null };
    announce("save", detail);
    let text;
    try {
      text = JSON.stringify(detail.state ?? null);
    } catch {
      // Told below, like every state that cannot be kept.
    }
    if (text === "null") return null;
    if (text !== undefined && bytesOf(text) <= STATE_BYTES) return text;
    console.warn(`plumb: the state this design gave to plumb:save was not kept; it must be JSON of at most ${STATE_BYTES} bytes`);
    return null;
  }

  // The animations that go by the clock. One that goes by scrolling is put back with the scroll position.
  function clockAnimations() {
    return document.getAnimations().flatMap((animation) => {
      const { target, pseudoElement } = animation.effect ?? {};
      if (!target || target === host || animation.timeline !== document.timeline || typeof animation.currentTime !== "number") return [];
      const name = (animation.animationName ?? animation.transitionProperty ?? animation.id ?? "").slice(0, 200);
      return [{ animation, target, pseudo: pseudoElement ?? null, name }];
    });
  }

  // Those in the window first, since a crowded page has more than a comment can keep.
  function keep(all, most, elementOf, describe) {
    const kept = [];
    const seen = all.map((one) => [inWindow(elementOf(one)), one]);
    for (const [, one] of [...seen.filter(([there]) => there), ...seen.filter(([there]) => !there)]) {
      if (kept.length === most) break;
      const selector = nameOf(elementOf(one));
      if (selector !== null) kept.push({ selector, ...describe(one) });
    }
    return kept;
  }

  function saveMoment() {
    const scrolled = [...document.querySelectorAll("*")].filter((one) => one !== document.scrollingElement && (one.scrollLeft !== 0 || one.scrollTop !== 0));
    const running = clockAnimations().filter(({ animation }) => animation.playState !== "finished");
    const played = [...document.querySelectorAll("video, audio")].filter(({ currentTime }) => currentTime > 0);
    const moment = {
      width: window.innerWidth,
      height: window.innerHeight,
      scrollbar: Math.min(100, Math.max(0, window.innerWidth - document.documentElement.clientWidth)),
      dark: matchMedia("(prefers-color-scheme: dark)").matches,
      x: window.scrollX,
      y: window.scrollY,
      scrolled: keep(scrolled, MOST.scrolled, (one) => one, ({ scrollLeft, scrollTop }) => ({ x: scrollLeft, y: scrollTop })),
      animations: keep(running, MOST.animations, ({ target }) => target, ({ pseudo, name, animation }) => ({ pseudo, name, time: animation.currentTime })),
      media: keep(played, MOST.media, (one) => one, ({ currentTime }) => ({ time: currentTime })),
      state: ownState(),
    };
    for (const list of [moment.animations, moment.scrolled, moment.media]) {
      while (list.length > 0 && bytesOf(JSON.stringify(moment)) > MOMENT_BYTES) list.pop();
    }
    return moment;
  }

  // Puts an animation at its time. One the moment does not name was over by then, so it is brought to its end.
  function holdAnimation({ animation, target, pseudo, name }) {
    if (!held.times.has(animation)) {
      const selector = selectorOf(target);
      const at = held.animations.findIndex((one) => one.selector === selector && one.pseudo === pseudo && one.name === name);
      held.times.set(animation, at === -1 ? null : held.animations.splice(at, 1)[0].time);
    }
    const time = held.times.get(animation);
    const { playState } = animation;
    if (time === null ? playState !== "running" : playState === "paused" && animation.currentTime === time) return;
    if (time === null) {
      const key = `${selectorOf(target)} ${pseudo} ${name}`;
      const again = held.ended.has(key);
      held.ended.add(key);
      try {
        // Only once: a design that starts the next one at the end of the last would flicker.
        if (!again) return animation.finish();
      } catch {
        // It has no end.
      }
    }
    animation.pause();
    if (time !== null) animation.currentTime = time;
  }

  function holdMedia(medium) {
    medium.pause();
    const at = held.media.findIndex(({ selector }) => find(selector) === medium);
    if (at === -1) return;
    if (medium.readyState > 0) medium.currentTime = held.media.splice(at, 1)[0].time;
    else if (medium.networkState === medium.NETWORK_IDLE && medium.preload !== "auto") {
      // It would load only once somebody plays it.
      medium.preload = "auto";
      medium.load();
    }
  }

  // Scrolls the window, or the part that is named, and says whether it got there.
  function put({ selector, x, y }) {
    const part = selector === null ? window : find(selector);
    if (part === null) return false;
    part.scrollTo({ left: x, top: y, behavior: "instant" });
    return Math.abs((part.scrollX ?? part.scrollLeft) - x) < 1 && Math.abs((part.scrollY ?? part.scrollTop) - y) < 1;
  }

  // Each place again until there is room to scroll that far, then never, so that the user can look around.
  function reach() {
    held.places = held.places.filter((place) => !put(place));
    held.reached = held.places.length === 0 || performance.now() > held.until;
    const marked = held.reached && held.selector ? find(held.selector) : null;
    // The design may have changed since. A part with no box, such as a closed menu's, has no place to go to.
    if (marked && marked.getClientRects().length > 0 && !inWindow(marked)) marked.scrollIntoView({ block: "center", behavior: "instant" });
  }

  // Every frame, since a design starts animations and videos whenever it likes.
  function hold() {
    if (!held.reached) reach();
    clockAnimations().forEach(holdAnimation);
    document.querySelectorAll("video, audio").forEach(holdMedia);
    if (held.last && held.reached) tellShown();
    requestAnimationFrame(hold);
  }

  // Said two frames after all of it is in place, when it has been drawn. What has not come in time leaves the view less
  // than whole. A design that draws itself has no such limit: only it knows when its frame is there.
  function tellShown() {
    const moving = document.fonts.status === "loading" || [...document.querySelectorAll("video")].some(({ seeking }) => seeking);
    const coming = moving || held.places.length > 0 || held.media.length > 0;
    if (held.drawing || (coming && performance.now() < held.until)) return;
    held.still += 1;
    if (held.still === 3) tell({ plumb: "shown", turn: held.turn, whole: !coming && !held.failed });
  }

  // Told twice, like the scroll position: once the design runs, and once all of it is there.
  // `turn` goes back with the answer, so that the page knows which design it is from.
  function showMoment({ scrollbar, x, y, scrolled, animations, media, state }, selector, last, turn) {
    const first = held === null;
    const now = {
      places: [{ selector: null, x, y }, ...scrolled], selector, animations: [...animations], media: [...media],
      times: new WeakMap(), ended: new Set(), reached: false, until: performance.now() + REACH_MS, turn, still: 0,
      // What has loaded stays so: the two may arrive the other way round.
      last: last || held?.last === true, drawing: true, failed: false,
    };
    held = now;
    // A phone's scrollbar takes no room, and text wraps differently beside one that does.
    if (first && scrollbar === 0) adopt("html { scrollbar-width: none !important }");
    reach();
    const detail = { state: JSON.parse(state), ready: null };
    announce("show", detail);
    Promise.resolve(detail.ready).catch(() => (now.failed = true)).then(() => (now.drawing = false));
    if (first) hold();
    refresh();
  }

  // ---------- pointing ----------

  function finish(pin, moment = null) {
    stopPointing();
    tell({ plumb: "pointed", pin, moment });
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
      finish(pinAt(pointing.target, left, top), saveMoment());
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  // The browser closes open popovers when a press and its release are both outside them, or both in the same one, and
  // no event can stop that. So the release is sent to the other side of that line from where the press was.
  function keepPopoversOpen(event) {
    // A manual popover, the host among them, is neither closed this way nor counted as inside.
    const closes = (element) => element?.popover !== "manual" && element?.matches?.(":popover-open");
    const open = [...document.querySelectorAll(":popover-open")].find(closes);
    if (!open) return;
    const inOne = event.composedPath().some((element) => closes(element) || closes(element.popoverTargetElement));
    (inOne ? document.documentElement : open).setPointerCapture(event.pointerId);
  }

  // Taken before the design sees it, so no link is followed and no button pressed by pointing at it. The place is the
  // one pressed, since the click may come after the design has changed; a click without a press has only itself.
  function onPointer(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "pointermove") aim(under(event));
    if (event.type === "pointerdown") {
      pointing.pressed = [pinAt(under(event), event.clientX, event.clientY), saveMoment()];
      keepPopoversOpen(event);
    }
    if (event.type === "click") finish(...(pointing.pressed ?? [pinAt(under(event), event.clientX, event.clientY), saveMoment()]));
  }

  function startPointing() {
    if (pointing) return;
    // The sheet gives the crosshair and keeps hover effects away. Beside a modal dialog it is inert and gets nothing,
    // so the pointer is listened for on the window.
    pointing = { shield: draw(SHIELD_STYLE), outline: draw(OUTLINE_STYLE), target: null, pressed: null };
    for (const type of POINTER_EVENTS) window.addEventListener(type, onPointer, true);
    window.addEventListener("keydown", onKey, true);
    refresh();
  }

  function stopPointing() {
    if (!pointing) return;
    pointing.shield.remove();
    pointing.outline.remove();
    pointing = null;
    for (const type of POINTER_EVENTS) window.removeEventListener(type, onPointer, true);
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
    if (data.plumb === "save") tell({ plumb: "saved", ask: data.ask, moment: saveMoment() });
    if (data.plumb === "show" && data.moment) showMoment(data.moment, data.selector, data.last === true, data.turn);
  });
  window.addEventListener("scroll", onMove, { capture: true, passive: true });
  window.addEventListener("resize", onMove);
  // Sent before the frame reports its load, which is how the page knows that the load was this design's. A load event
  // the design makes itself has no such report after it, and would hide the next time the design leaves.
  window.addEventListener("load", (event) => event.isTrusted && tell({ plumb: "loaded" }), true);
  if (!hasOwnScrollbar()) adopt(SCROLLBAR_RULES);
  tell({ plumb: "screen", screen: /\/raw\/([^/]+)\.html$/.exec(location.pathname)?.[1] ?? null });
}

const POINTER = `<script>(${designScript})()</script>`;

export function injectPointer(html) {
  const at = [...html.matchAll(/<\/body\s*>/gi)].at(-1)?.index ?? html.length;
  return html.slice(0, at) + POINTER + html.slice(at);
}
