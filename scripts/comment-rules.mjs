// What a comment may be, for the preview on the user's machine and for the hosted one, where there is no Node:
// this file imports nothing.
export const LIMITS = Object.freeze({ text: 2000, name: 60, comments: 500, replies: 50 });

const SELECTOR_LIMIT = 500;
const WIDTH_MIN = 100;
const WIDTH_MAX = 8000;
const VIA = ["owner", "reviewer", "agent"];
const SEEN_KINDS = ["release", "revision"];
const SCREEN_FILE = /^([A-Za-z0-9][A-Za-z0-9._-]*)\.html$/;

export class StoreError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "StoreError";
    this.code = code;
  }
}

export const invalid = (message) => new StoreError("invalid", message);
export const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function screenName(fileName) {
  return typeof fileName === "string" ? (SCREEN_FILE.exec(fileName)?.[1] ?? null) : null;
}

// A file edited by hand must not crash a later reader, so every field that is read back is checked.
const isEntry = (value) => isObject(value) && ["author", "text", "at"].every((key) => typeof value[key] === "string") && VIA.includes(value.via);

const isComment = (value) =>
  isEntry(value) &&
  typeof value.id === "string" &&
  isObject(value.seen) &&
  (value.pin === null || isObject(value.pin)) &&
  Array.isArray(value.replies) &&
  value.replies.every(isEntry) &&
  typeof value.resolved === "boolean";

export function parseScreen(raw) {
  try {
    const data = JSON.parse(raw);
    return data?.format === 1 && Array.isArray(data.comments) && data.comments.every(isComment) ? data.comments : null;
  } catch {
    return null;
  }
}

function trimmed(value, limit, what) {
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "" || text.length > limit) throw invalid(`${what} must be 1 to ${limit} characters`);
  return text;
}

function entry(fields) {
  if (!isObject(fields)) throw invalid("a comment needs an author, via and text");
  const { author, via, text } = fields;
  if (!VIA.includes(via)) throw invalid(`via must be one of ${VIA.join(", ")}`);
  return { author: trimmed(author, LIMITS.name, "a name"), via, text: trimmed(text, LIMITS.text, "a comment") };
}

function checkSeen(seen) {
  if (!SEEN_KINDS.includes(seen?.kind) || !Number.isInteger(seen.number) || seen.number < 0) {
    throw invalid("seen must name a release or revision number");
  }
  return { kind: seen.kind, number: seen.number };
}

const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

function checkPin(pin) {
  if (pin === null || pin === undefined) return null;
  const { selector, x, y, width } = pin;
  if (typeof selector !== "string" || selector === "" || selector.length >= SELECTOR_LIMIT) {
    throw invalid(`a pin needs a selector under ${SELECTOR_LIMIT} characters`);
  }
  if (!within(x, 0, 1) || !within(y, 0, 1) || !within(width, WIDTH_MIN, WIDTH_MAX)) {
    throw invalid("a pin's position or width is out of range");
  }
  return { selector, x, y, width };
}

// What the page showed when a comment was written, checked and copied field by field, or null. The preview's page runs
// this too, sent as its own source, so it uses nothing from outside itself.
export function readMoment(value) {
  const within = (number, min, max) => Number.isFinite(number) && number >= min && number <= max;
  const isText = (text, min, max) => typeof text === "string" && text.length >= min && text.length <= max;
  const isPlace = (number) => within(number, -1e7, 1e7);
  const bytesOf = (text) => new TextEncoder().encode(text).length;
  const { width, height, scrollbar, dark, x, y, scrolled, animations, media, state } = value ?? {};
  const list = (items, most, isRight, copy) =>
    Array.isArray(items) && items.length <= most && items.every((one) => isText(one?.selector, 1, 499) && isRight(one)) ? items.map(copy) : null;
  const moment = {
    width, height, scrollbar, dark, x, y,
    scrolled: list(scrolled, 20, (one) => isPlace(one.x) && isPlace(one.y), (one) => ({ selector: one.selector, x: one.x, y: one.y })),
    animations: list(
      animations, 100,
      (one) => (one.pseudo === null || (isText(one.pseudo, 3, 100) && one.pseudo.startsWith("::"))) && isText(one.name, 0, 200) && within(one.time, -1e9, 1e9),
      (one) => ({ selector: one.selector, pseudo: one.pseudo, name: one.name, time: one.time }),
    ),
    media: list(media, 20, (one) => within(one.time, 0, 1e9), (one) => ({ selector: one.selector, time: one.time })),
    state,
  };
  const right =
    within(width, 100, 8000) && within(height, 1, 8000) && within(scrollbar, 0, 100) && typeof dark === "boolean" && isPlace(x) && isPlace(y) &&
    moment.scrolled && moment.animations && moment.media && (state === null || (isText(state, 1, 4000) && bytesOf(state) <= 4000));
  if (!right || bytesOf(JSON.stringify(moment)) > 8192) return null;
  try {
    JSON.parse(state);
  } catch {
    return null;
  }
  return moment;
}

function checkMoment(moment) {
  if (moment === null || moment === undefined) return null;
  const read = readMoment(moment);
  if (read === null) throw invalid("a comment's moment is not valid");
  return read;
}

function newId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(4));
  return `c${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 7)}`;
}

export function makeComment(comments, fields = {}) {
  const { author, via, text } = entry(fields);
  const seen = checkSeen(fields.seen);
  const pin = checkPin(fields.pin);
  const moment = checkMoment(fields.moment);
  if (comments.length >= LIMITS.comments) throw new StoreError("full", `the screen has ${LIMITS.comments} comments`);
  return { id: newId(), author, via, text, at: new Date().toISOString(), seen, pin, moment, replies: [], resolved: false };
}

export function pushReply(comment, fields) {
  const reply = entry(fields);
  if (comment.replies.length >= LIMITS.replies) throw new StoreError("full", `the comment has ${LIMITS.replies} replies`);
  comment.replies.push({ ...reply, at: new Date().toISOString() });
  // A resolved comment is left out of the list, so an answer to it would otherwise never be read.
  if (reply.via !== "agent") comment.resolved = false;
}

export function markResolved(comment, resolved) {
  if (typeof resolved !== "boolean") throw invalid("resolved must be true or false");
  comment.resolved = resolved;
}

// `known` holds the ids that were online before: one of those missing now was deleted there, not written here.
export function mergeComments(local, hosted, known) {
  const online = new Set([...known, ...hosted.map(({ id }) => id)]);
  return [...hosted, ...local.filter(({ id }) => !online.has(id))].sort((a, b) => a.at.localeCompare(b.at));
}
