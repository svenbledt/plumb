// The preview's comment files, <plumbDir>/comments/<screen>.json. The server and the command line both write
// through here, so every limit and check lives in one place.
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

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

const invalid = (message) => new StoreError("invalid", message);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function screenName(fileName) {
  return typeof fileName === "string" ? (SCREEN_FILE.exec(fileName)?.[1] ?? null) : null;
}

// A sandbox can refuse this and allow it a moment later, so it is told as a plain fact and not as a fault.
function makeFolder(path) {
  try {
    mkdirSync(path, { recursive: true });
  } catch (error) {
    throw new StoreError("blocked", `could not create the folder ${path} (${error.code})`);
  }
}

export function ensurePlumbDir(projectDir) {
  if (typeof projectDir !== "string" || !statSync(projectDir, { throwIfNoEntry: false })?.isDirectory()) {
    throw invalid("the project folder does not exist");
  }
  const plumbDir = join(projectDir, ".plumb");
  makeFolder(plumbDir);
  try {
    writeFileSync(join(plumbDir, ".gitignore"), "*\n", { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw new StoreError("blocked", `could not write in the folder ${plumbDir} (${error.code})`);
  }
  return plumbDir;
}

function commentsDir(plumbDir) {
  if (typeof plumbDir !== "string" || plumbDir === "") throw invalid("no .plumb folder given");
  const dir = join(plumbDir, "comments");
  makeFolder(dir);
  return dir;
}

function screenFile(plumbDir, screen) {
  if (typeof screen !== "string" || screenName(`${screen}.html`) !== screen) throw invalid("not a screen name");
  return join(commentsDir(plumbDir), `${screen}.json`);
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

function parseScreen(raw) {
  try {
    const data = JSON.parse(raw);
    return data?.format === 1 && Array.isArray(data.comments) && data.comments.every(isComment) ? data.comments : null;
  } catch {
    return null;
  }
}

export function loadScreen(plumbDir, screen) {
  const file = screenFile(plumbDir, screen);
  const empty = { format: 1, screen, comments: [] };
  let raw;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return empty;
    throw error;
  }
  const comments = parseScreen(raw);
  if (comments) return { ...empty, comments };
  // Moved, not overwritten: the next write would otherwise destroy what the user can still repair.
  const aside = `${file}.broken-${Date.now()}`;
  renameSync(file, aside);
  process.stderr.write(`plumb: a comment file could not be read and was moved to ${aside}\n`);
  return empty;
}

// Written beside the target and renamed over it, so a crash never leaves half a file.
function saveScreen(plumbDir, data) {
  const file = screenFile(plumbDir, data.screen);
  const temporary = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`);
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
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

export function addComment(plumbDir, screen, fields = {}) {
  const { author, via, text } = entry(fields);
  const seen = checkSeen(fields.seen);
  const pin = checkPin(fields.pin);
  const data = loadScreen(plumbDir, screen);
  if (data.comments.length >= LIMITS.comments) throw new StoreError("full", `${screen} has ${LIMITS.comments} comments`);
  const id = `c${randomBytes(4).toString("hex").slice(0, 7)}`;
  const comment = { id, author, via, text, at: new Date().toISOString(), seen, pin, replies: [], resolved: false };
  data.comments.push(comment);
  saveScreen(plumbDir, data);
  return comment;
}

function screens(plumbDir) {
  return readdirSync(commentsDir(plumbDir))
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -".json".length))
    .filter((screen) => screenName(`${screen}.html`) === screen)
    .sort();
}

function find(plumbDir, id) {
  if (typeof id !== "string") throw invalid("a comment id is needed");
  for (const screen of screens(plumbDir)) {
    const data = loadScreen(plumbDir, screen);
    const index = data.comments.findIndex((comment) => comment.id === id);
    if (index !== -1) return { data, index, comment: data.comments[index] };
  }
  return null;
}

function change(plumbDir, id, edit) {
  const found = find(plumbDir, id);
  if (!found) throw new StoreError("not-found", "no comment has that id");
  edit(found.comment);
  saveScreen(plumbDir, found.data);
  return found.comment;
}

export function addReply(plumbDir, id, fields) {
  const reply = entry(fields);
  return change(plumbDir, id, (comment) => {
    if (comment.replies.length >= LIMITS.replies) throw new StoreError("full", `the comment has ${LIMITS.replies} replies`);
    comment.replies.push({ ...reply, at: new Date().toISOString() });
    // A resolved comment is left out of the list, so an answer to it would otherwise never be read.
    if (reply.via !== "agent") comment.resolved = false;
  });
}

export function setResolved(plumbDir, id, resolved) {
  if (typeof resolved !== "boolean") throw invalid("resolved must be true or false");
  return change(plumbDir, id, (comment) => {
    comment.resolved = resolved;
  });
}

export function removeComment(plumbDir, id) {
  const found = find(plumbDir, id);
  if (!found) return false;
  found.data.comments.splice(found.index, 1);
  saveScreen(plumbDir, found.data);
  return true;
}

export function listComments(plumbDir, options = {}) {
  if (!isObject(options)) throw invalid("list options must be an object");
  const { all = false } = options;
  return screens(plumbDir)
    .flatMap((screen) => loadScreen(plumbDir, screen).comments.map((comment) => ({ ...comment, screen })))
    .filter((comment) => all || !comment.resolved)
    .sort((a, b) => a.at.localeCompare(b.at));
}
