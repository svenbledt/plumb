// The preview's comment files, <plumbDir>/comments/<screen>.json. The server and the command line both write
// through here; what a comment may be is in comment-rules.mjs.
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { invalid, isObject, LIMITS, makeComment, markResolved, parseScreen, pushReply, screenName, StoreError } from "./comment-rules.mjs";

export { LIMITS, screenName, StoreError };

// A sandbox can refuse this and allow it a moment later, so it is told as a plain fact and not as a fault.
function makeFolder(path) {
  try {
    mkdirSync(path, { recursive: true });
  } catch (error) {
    throw new StoreError("blocked", `could not create the folder ${path} (${error.code})`);
  }
}

// Tells a folder from another one made later at the same place, which an old watcher would not report on.
export function folderKey(folder) {
  try {
    const { ino, birthtimeNs } = statSync(folder, { bigint: true });
    return `${ino}:${birthtimeNs}`;
  } catch {
    return null;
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

// Puts another state of a screen's comments in place, as fetched from a hosted preview.
export function replaceComments(plumbDir, screen, comments) {
  saveScreen(plumbDir, { ...loadScreen(plumbDir, screen), comments });
}

export function addComment(plumbDir, screen, fields = {}) {
  const data = loadScreen(plumbDir, screen);
  const comment = makeComment(data.comments, fields);
  data.comments.push(comment);
  saveScreen(plumbDir, data);
  return comment;
}

export function screens(plumbDir) {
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
  return change(plumbDir, id, (comment) => pushReply(comment, fields));
}

export function setResolved(plumbDir, id, resolved) {
  return change(plumbDir, id, (comment) => markResolved(comment, resolved));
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
