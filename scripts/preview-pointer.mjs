// The small script put into a design shown in the preview: it finds and marks the places comments point at.
//
// It and the page around the design (preview-page.mjs) talk by postMessage only, in objects with a `plumb` field:
//   page to design:  scroll { y }, pins { pins: [{ n, selector, x, y }] }, point { on }
//   design to page:  screen { screen } once it runs, loaded {} at its load event, scroll { y }, pins { missing: [n] }
//                    in answer to every pins and whenever it changes, pointed { pin }, where a pin of null means the
//                    user gave up pointing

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

  let host = null;
  let root = null;
  let above = [];
  let marks = [];
  let reported = null;
  let pointing = null;
  let frameAsked = false;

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

  function greyScrollbar() {
    if (hasOwnScrollbar()) return;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(SCROLLBAR_RULES);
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
      pointing.pressed = pinAt(under(event), event.clientX, event.clientY);
      keepPopoversOpen(event);
    }
    if (event.type === "click") finish(pointing.pressed ?? pinAt(under(event), event.clientX, event.clientY));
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
  });
  window.addEventListener("scroll", onMove, { capture: true, passive: true });
  window.addEventListener("resize", onMove);
  // Sent before the frame reports its load, which is how the page knows that the load was this design's. A load event
  // the design makes itself has no such report after it, and would hide the next time the design leaves.
  window.addEventListener("load", (event) => event.isTrusted && tell({ plumb: "loaded" }), true);
  greyScrollbar();
  tell({ plumb: "screen", screen: /\/raw\/([^/]+)\.html$/.exec(location.pathname)?.[1] ?? null });
}

const POINTER = `<script>(${designScript})()</script>`;

export function injectPointer(html) {
  const at = [...html.matchAll(/<\/body\s*>/gi)].at(-1)?.index ?? html.length;
  return html.slice(0, at) + POINTER + html.slice(at);
}
