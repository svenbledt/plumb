// A preview hosted on the user's Cloudflare account, seen from their machine: the record of it in the project, and
// the calls that bring releases and comments up and the comments back. It starts no program.
import { randomBytes } from "node:crypto";
import { lstatSync, openSync, readdirSync, readFileSync, readSync, closeSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { mergeComments, parseScreen, screenName } from "./comment-rules.mjs";
import { HOSTED, plainPath } from "./hosted-worker.mjs";
import { ACCOUNT_ID, WORKER_NAME } from "./preview-cloud.mjs";
import { folderKey, loadScreen, replaceComments, screens } from "./preview-store.mjs";

const DAY_MS = 24 * 3600e3;
const CALL_MS = 30_000;
const BATCH_BYTES = 1024 * 1024;
const REFRESH_MS = 15_000;
const ADDRESS = /^https:\/\/(plumb-[a-z0-9]{8})\.[a-z0-9-]{1,63}\.workers\.dev$/;
const KEY = /^[\w-]{22}$/;
const KEYS = ["owner", "reviewer", "files", "agent"];

const MESSAGES = {
  offline: "the hosted preview cannot be reached; check the connection and try again",
  gone: "the hosted preview is no longer at its address",
  ended: "the hosted preview has ended; run host again to bring it back",
  "too-many-files": `the design has more than ${HOSTED.files} files, which a hosted preview does not take`,
  "too-large": `the design is over ${HOSTED.release / 1024 / 1024} MB, which a hosted preview does not take`,
  unreadable: "the record of the hosted preview (.plumb/hosting.json) cannot be read",
};

export class HostingError extends Error {
  constructor(code, message = MESSAGES[code] ?? `the hosted preview refused this (${code})`) {
    super(message);
    this.name = "HostingError";
    this.code = code;
  }
}

// ---------- the record ----------

const recordFile = (plumbDir) => join(plumbDir, "hosting.json");

export function newHosting(plumbDir, { days }) {
  const letters = Array.from(randomBytes(8), (byte) => "abcdefghijklmnopqrstuvwxyz234567"[byte % 32]).join("");
  const keys = Object.fromEntries(KEYS.map((name) => [name, randomBytes(16).toString("base64url")]));
  return { name: `plumb-${letters}`, address: null, account: null, keys, ends: Date.now() + days * DAY_MS, known: [], folder: folderKey(plumbDir) };
}

function usable({ name, address, account, keys, ends, known, folder } = {}) {
  return (
    // The name is what gets deleted and the address what gets asked, so both have to be the same page.
    WORKER_NAME.test(name) && (address === null || (ADDRESS.exec(address)?.[1] === name && account !== null)) && (account === null || ACCOUNT_ID.test(account)) &&
    KEYS.every((key) => typeof keys?.[key] === "string" && KEY.test(keys[key])) && Number.isInteger(ends) &&
    Array.isArray(known) && known.every((id) => typeof id === "string") && typeof folder === "string"
  );
}

// Null when nothing is hosted. A record that cannot be read is an error and not a null: a page may be online behind it.
export function readHosting(plumbDir) {
  let raw;
  try {
    raw = readFileSync(recordFile(plumbDir), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new HostingError("unreadable");
  }
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    throw new HostingError("unreadable");
  }
  if (record === null || !usable(record)) throw new HostingError("unreadable");
  return { record, foreign: record.folder !== folderKey(plumbDir) };
}

export function writeHosting(plumbDir, record) {
  const temporary = `${recordFile(plumbDir)}.${process.pid}.tmp`;
  try {
    rmSync(temporary, { force: true });
    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    renameSync(temporary, recordFile(plumbDir));
  } finally {
    rmSync(temporary, { force: true });
  }
}

// Adds to the ids that were online. The record is read again: a command may have moved the end or removed the preview
// since, and an old copy written back would undo that.
function noteKnown(plumbDir, name, ids) {
  const now = readHosting(plumbDir)?.record;
  if (now?.name !== name || ids.every((id) => now.known.includes(id))) return;
  writeHosting(plumbDir, { ...now, known: [...new Set([...now.known, ...ids])] });
}

export const forgetHosting = (plumbDir) => rmSync(recordFile(plumbDir), { force: true });

export const hostLinks = ({ address, keys }) => ({ host: `${address}/o/${keys.owner}/`, reviewers: `${address}/r/${keys.reviewer}/` });

// ---------- the calls ----------

export async function callHosted({ address, keys }, method, path, body) {
  const raw = body instanceof Uint8Array;
  const headers = { Authorization: `Bearer ${keys.agent}` };
  if (body !== undefined && !raw) headers["Content-Type"] = "application/json";
  let answer;
  let words;
  try {
    answer = await fetch(`${address}/a/${path}`, {
      method,
      headers,
      body: raw || body === undefined ? body : JSON.stringify(body),
      // The key goes to this address and to no other.
      redirect: "error",
      signal: AbortSignal.timeout(CALL_MS),
    });
    words = await answer.text();
  } catch {
    throw new HostingError("offline");
  }
  let value = null;
  try {
    value = words === "" ? null : JSON.parse(words);
  } catch {
    // Not from the preview: Cloudflare's own page, for one.
  }
  if (answer.ok) return value;
  throw new HostingError(answer.status === 404 ? "gone" : typeof value?.error === "string" ? value.error : "offline");
}

// Whether the address answers, and not as Plumb's: silence may be the user's own connection.
export async function addressIsGone(record) {
  try {
    const answer = await fetch(hostLinks(record).host, { redirect: "manual", signal: AbortSignal.timeout(CALL_MS) });
    await answer.body?.cancel();
    return answer.status === 404;
  } catch {
    return false;
  }
}

// ---------- a release ----------

function filesIn(folder, below = "") {
  return readdirSync(join(folder, below), { withFileTypes: true }).flatMap((entry) => {
    const path = below === "" ? entry.name : `${below}/${entry.name}`;
    if (entry.isDirectory()) return filesIn(folder, path);
    // A release of Plumb's holds no links, so one here came from somewhere else.
    return entry.isFile() ? [{ path, size: lstatSync(join(folder, path)).size }] : [];
  });
}

async function sendFile(record, upload, index, file, size) {
  const handle = openSync(file, "r");
  try {
    for (let part = 0; part * HOSTED.part < size; part += 1) {
      const content = new Uint8Array(Math.min(HOSTED.part, size - part * HOSTED.part));
      if (readSync(handle, content, 0, content.length, part * HOSTED.part) !== content.length) throw new Error(`${file} changed while it was sent`);
      await callHosted(record, "PUT", `upload/${upload}/${index}/${part}`, content);
    }
  } finally {
    closeSync(handle);
  }
}

// A release's files, or an error when it is past what a hosted preview takes.
export function releaseFiles(plumbDir, number) {
  const files = filesIn(join(plumbDir, "released", String(number)));
  const odd = files.find(({ path }) => !plainPath(path));
  if (odd) throw new HostingError("odd-name", `a hosted preview does not take the file ${JSON.stringify(odd.path)}; give it a shorter name without a colon, a backslash or a leading dot, and release again`);
  if (files.length > HOSTED.files) throw new HostingError("too-many-files");
  if (files.reduce((sum, { size }) => sum + size, 0) > HOSTED.release) throw new HostingError("too-large");
  return files;
}

// Brings a release up, then the comments on its screens that were never online.
export async function uploadRelease(record, plumbDir, number) {
  const folder = join(plumbDir, "released", String(number));
  const files = releaseFiles(plumbDir, number);
  const { upload } = await callHosted(record, "POST", "upload", { number, files });
  for (const [index, { path, size }] of files.entries()) await sendFile(record, upload, index, join(folder, path), size);
  await callHosted(record, "POST", `upload/${upload}/done`, {});

  const known = new Set(record.known);
  for (const screen of files.map(({ path }) => screenName(path)).filter(Boolean)) {
    const fresh = loadScreen(plumbDir, screen).comments.filter(({ id }) => !known.has(id));
    for (const batch of batches(fresh)) {
      await callHosted(record, "POST", "comments", { screen, comments: batch });
      // After each batch, or an interruption would have a comment deleted online go up again.
      noteKnown(plumbDir, record.name, batch.map(({ id }) => id));
    }
  }
}

function batches(comments) {
  const made = [];
  let bytes = Infinity;
  for (const comment of comments) {
    const size = Buffer.byteLength(JSON.stringify(comment));
    if (bytes + size > BATCH_BYTES) {
      made.push([]);
      bytes = 0;
    }
    made.at(-1).push(comment);
    bytes += size;
  }
  return made;
}

// ---------- comments ----------

// Brings the comments back into the project's files. All are fetched before the first is written, so a connection
// that breaks off changes nothing.
export async function pullComments(record, plumbDir) {
  const { phase, commented } = await callHosted(record, "GET", "state");
  // Deleted there for good, some time after the end. Their absence says nothing about the ones kept here.
  if (phase === "empty") return;
  const names = [...new Set([...commented, ...screens(plumbDir)])].filter((screen) => screenName(`${screen}.html`) === screen);
  const fetched = [];
  for (const screen of names) {
    const { comments } = await callHosted(record, "GET", `comments?screen=${encodeURIComponent(screen)}`);
    const valid = parseScreen(JSON.stringify({ format: 1, comments }));
    if (!valid) throw new HostingError("invalid", "the hosted preview sent comments that cannot be read; nothing was changed");
    fetched.push([screen, valid]);
  }
  for (const [screen, hosted] of fetched) {
    const { comments } = loadScreen(plumbDir, screen);
    const merged = mergeComments(comments, hosted, record.known);
    if (JSON.stringify(merged) !== JSON.stringify(comments)) replaceComments(plumbDir, screen, merged);
  }
  noteKnown(plumbDir, record.name, fetched.flatMap(([, comments]) => comments.map(({ id }) => id)));
}

// The comments of a project whose preview may be hosted. A change goes to the hosted page, where the others see it, and
// comes back from there; `here` makes it in the project's files, for a comment or a screen that is not online.
export function hostedComments(plumbDir) {
  let looked = 0;
  let pulling = Promise.resolve();

  // The preview this project's comments live in, or null. A record from another folder is not acted on unasked.
  function active() {
    try {
      const found = readHosting(plumbDir());
      return found && !found.foreign && found.record.address ? found.record : null;
    } catch {
      return null;
    }
  }

  // One after the other, or an older answer could overwrite a newer one.
  function pull() {
    const next = pulling.then(async () => {
      const record = active();
      if (record) await pullComments(record, plumbDir());
    });
    pulling = next.catch(() => {});
    return next;
  }

  async function change(method, path, body, here) {
    const record = active();
    if (!record) return here();
    let value;
    try {
      value = await callHosted(record, method, `comments/${path}`, body);
    } catch (error) {
      if (error.code === "gone") return here();
      throw error;
    }
    // Made already; the next look brings what this one could not.
    await pull().catch(() => {});
    return value ?? true;
  }

  // Asks for news in the background, for a page that is being looked at.
  function refresh() {
    if (Date.now() - looked < REFRESH_MS || !active()) return;
    looked = Date.now();
    pull().catch(() => {});
  }

  return { active, pull, change, refresh };
}
