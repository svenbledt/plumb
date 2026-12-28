#!/usr/bin/env node
// Starts the preview server and talks to it. Usage: node preview.mjs <command> [--project <dir>]
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs as readArgs } from "node:util";

import { isObject, readMoment } from "./comment-rules.mjs";
import { isMain } from "./is-main.mjs";
import { ACCOUNT_ID, WORKER_NAME } from "./preview-cloud.mjs";
import { deleteByName, findHosted, host, hostedLines, unhost } from "./preview-host.mjs";
import { hostedComments, HostingError, hostLinks, uploadRelease } from "./preview-hosting.mjs";
import { createPreview } from "./preview-server.mjs";
import { addReply, ensurePlumbDir, folderKey, listComments, removeComment, setResolved, StoreError } from "./preview-store.mjs";
import { configWarning, findTunnel, startTunnel, tunnelConfig, validEmail } from "./preview-tunnel.mjs";
import { findBrowser, parseName, photograph } from "./screenshot.mjs";

const USAGE =
  "usage: node preview.mjs serve [<file or folder>] [--port <n>] [--foreground] | release | share [--allow <email>]... [--for <hours>]" +
  " | unshare | host [--for <days>] [--account <id>] [--moved] | unhost [--moved] [--find] [--name <name>] [--account <id>] | status | comments [--all] [--json] | look <id> <folder> [--now] | reply <id> <text> | resolve <id> | remove <id> | stop   [--project <dir>]";
const NO_TUNNEL = "no tunnel program found; run plumb:remote-share to set one up";
const NONE_RUNS = "no preview server is running";
const NO_SERVER = `${NONE_RUNS}; start one with: node preview.mjs serve`;
const NO_COMMENT = "no comment has that id";
const DONE = { reply: "replied", resolve: "resolved", remove: "removed" };
const EXIT = { usage: 1, noTunnel: 2, noServer: 3 };
const DEFAULT_PORT = 4400;
const DEFAULT_HOURS = 24;
const MAX_HOURS = 168;
const DEFAULT_DAYS = 14;
const MAX_DAYS = 60;
const ALIVE_MS = 1000;
// How long a server that does not answer is waited for: a release of a large design holds it up.
const BUSY_MS = 5000;
// A share waits for the tunnel's address and a release copies the whole design.
const ASK_MS = 60_000;
const STOP_MS = 15_000;
const START_MS = 10_000;
// How often a server looks whether the state file is still its own.
const CHECK_MS = 10_000;
// The state file's lock is held for an instant, so one that is there this long was left by a process that was killed.
const LOCK_MS = 2000;
const LOCK_WAIT_MS = 8000;

// The arguments each command takes, fewest and most, and the flags besides --project.
const COMMANDS = {
  serve: [0, 1, "port", "foreground"],
  release: [0, 0],
  share: [0, 0, "allow", "for"],
  unshare: [0, 0],
  host: [0, 0, "for", "account", "moved"],
  unhost: [0, 0, "moved", "find", "name", "account"],
  status: [0, 0],
  comments: [0, 0, "all", "json"],
  look: [2, 2, "now"],
  reply: [2, 2],
  resolve: [1, 1],
  remove: [1, 1],
  stop: [0, 0],
};
const OPTIONS = {
  project: { type: "string" },
  port: { type: "string" },
  foreground: { type: "boolean" },
  allow: { type: "string", multiple: true },
  for: { type: "string" },
  account: { type: "string" },
  name: { type: "string" },
  moved: { type: "boolean" },
  find: { type: "boolean" },
  all: { type: "boolean" },
  json: { type: "boolean" },
  now: { type: "boolean" },
};

class CliError extends Error {
  constructor(message, exit = 1) {
    super(message);
    this.exit = exit;
  }
}

class UsageError extends CliError {
  constructor(message) {
    super(message, EXIT.usage);
    this.name = "UsageError";
  }
}

function wholeNumber(value, fallback, min, max, flag) {
  if (value === undefined) return fallback;
  const number = /^\d{1,5}$/.test(value) ? Number(value) : NaN;
  if (!(number >= min && number <= max)) throw new UsageError(`${flag} takes a whole number from ${min} to ${max}`);
  return number;
}

export function parseArgs(argv) {
  let parsed;
  try {
    parsed = readArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    throw new UsageError(error.message.split("\n")[0]);
  }
  const { values } = parsed;
  const [command, ...args] = parsed.positionals;
  if (!Object.hasOwn(COMMANDS, command ?? "")) throw new UsageError(command === undefined ? "no command given" : "unknown command");
  const [fewest, most, ...flags] = COMMANDS[command];
  if (args.length < fewest || args.length > most) throw new UsageError(`${command} takes a different number of arguments`);
  const extra = Object.keys(values).find((name) => name !== "project" && !flags.includes(name));
  if (extra) throw new UsageError(`${command} takes no --${extra}`);
  const allow = values.allow ?? [];
  if (!allow.every(validEmail)) throw new UsageError("--allow takes an email address");
  if (values.account !== undefined && !ACCOUNT_ID.test(values.account)) throw new UsageError("--account takes the id of a Cloudflare account");
  if (values.name !== undefined && !WORKER_NAME.test(values.name)) throw new UsageError("--name takes a name that unhost --find lists");
  return {
    command,
    args,
    project: values.project,
    port: wholeNumber(values.port, undefined, 0, 65535, "--port"),
    foreground: values.foreground ?? false,
    ...(command === "host" ? { days: wholeNumber(values.for, DEFAULT_DAYS, 1, MAX_DAYS, "--for") } : { hours: wholeNumber(values.for, DEFAULT_HOURS, 1, MAX_HOURS, "--for") }),
    account: values.account,
    name: values.name,
    moved: values.moved ?? false,
    find: values.find ?? false,
    allow,
    all: values.all ?? false,
    json: values.json ?? false,
    now: values.now ?? false,
  };
}

const stateFile = (plumbDir) => join(plumbDir, "preview.json");

// What a running server left for the other commands, or null when there is nothing usable.
export function readState(plumbDir) {
  let state;
  try {
    state = JSON.parse(readFileSync(stateFile(plumbDir), "utf8"));
  } catch {
    return null;
  }
  const { pid, port, secret, url } = state ?? {};
  const usable = Number.isInteger(pid) && pid > 0 && Number.isInteger(port) && port > 0 && port <= 65535;
  return usable && typeof secret === "string" && /^[\w-]+$/.test(secret) && typeof url === "string" ? { pid, port, secret, url } : null;
}

// Whether two state files are one server's. Not by the secret alone, which the next server may have too.
const sameServer = (a, b) => a?.secret === b?.secret && a?.pid === b?.pid;

const linkFile = (plumbDir) => join(plumbDir, "link.json");

// The port and secret of the server before, or null. They count only in the folder they were written in: a copied
// project would otherwise have a link that another copy uses, or that somebody else knows.
export function readLink(plumbDir) {
  let link;
  try {
    link = JSON.parse(readFileSync(linkFile(plumbDir), "utf8"));
  } catch {
    return null;
  }
  const { port, secret, folder } = link ?? {};
  const usable = Number.isInteger(port) && port > 0 && port <= 65535 && typeof secret === "string" && /^[\w-]{22}$/.test(secret);
  return usable && typeof folder === "string" && folder === folderKey(plumbDir) ? { port, secret } : null;
}

// Kept after the server has ended, so that a page left open shows the next one.
function writeLink(plumbDir, { port, secret }) {
  const temporary = `${linkFile(plumbDir)}.${process.pid}.tmp`;
  try {
    rmSync(temporary, { force: true });
    writeFileSync(temporary, `${JSON.stringify({ port, secret, folder: folderKey(plumbDir) })}\n`, { mode: 0o600, flag: "wx" });
    renameSync(temporary, linkFile(plumbDir));
  } catch {
    // The preview works without it; only the next one gets another link.
    rmSync(temporary, { force: true });
  }
}

// What a file that another process has answers with. Windows uses the last three, also for one being deleted.
const HELD = ["EEXIST", "EPERM", "EACCES", "EBUSY"];

// Creates the file if it is not there. The error is returned when somebody else has it.
function claim(file) {
  try {
    writeFileSync(file, randomUUID(), { flag: "wx" });
    return null;
  } catch (error) {
    if (!HELD.includes(error.code)) throw error;
    return error;
  }
}

function contents(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

const giveBack = (file) => rmSync(file, { force: true, maxRetries: 5, retryDelay: 20 });

// Deletes a lock that a killed process left. One server at a time, and only the lock that was seen before: several
// servers may have waited for it, and the first of them has perhaps taken a new one already.
function clearLock(lock, left) {
  const guard = `${lock}.clear`;
  if (claim(guard)) return;
  try {
    if (contents(lock) === left) rmSync(lock, { force: true });
  } catch (error) {
    // Still being read by somebody: the caller tries again.
    if (!HELD.includes(error.code)) throw error;
  } finally {
    giveBack(guard);
  }
}

// Runs `change` while no other server claims or gives up the state file. An exclusive create does that on every file
// system, where a hard link does not, and a lock lets a dead server's file be checked and replaced as one step.
async function withLock(plumbDir, change) {
  const lock = `${stateFile(plumbDir)}.lock`;
  const end = Date.now() + LOCK_WAIT_MS;
  let seen = null;
  let since = 0;
  for (let refusal; (refusal = claim(lock)); await sleep(10)) {
    const holder = contents(lock);
    if (holder !== seen) [seen, since] = [holder, Date.now()];
    else if (holder !== null && Date.now() - since > LOCK_MS) clearLock(lock, holder);
    if (Date.now() < end) continue;
    if (refusal.code !== "EEXIST") throw refusal;
    throw new CliError(`another preview server seems to be starting; if none is, delete ${lock} and ${lock}.clear`);
  }
  try {
    return await change();
  } finally {
    giveBack(lock);
  }
}

const isRunning = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
};

// A server killed while it wrote its state file leaves its secret behind in a file of its own.
function clearTemporaries(plumbDir) {
  for (const name of readdirSync(plumbDir)) {
    const pid = Number(/^preview\.json\.([1-9]\d{0,9})\.tmp$/.exec(name)?.[1]);
    if (!pid || isRunning(pid)) continue;
    try {
      rmSync(join(plumbDir, name), { force: true });
    } catch {
      // Harmless, and the next server tries again.
    }
  }
}

// The owner's secret is in it, so only the user may read it. A file written since `replaced` was read belongs to a
// server that started at the same time: it is returned and left alone, or nothing could stop that server any more.
// Called with the lock held.
async function writeState(plumbDir, state, replaced) {
  const temporary = `${stateFile(plumbDir)}.${process.pid}.tmp`;
  try {
    clearTemporaries(plumbDir);
    rmSync(temporary, { force: true });
    writeFileSync(temporary, `${JSON.stringify(state)}\n`, { mode: 0o600, flag: "wx" });
    const other = readState(plumbDir);
    if (other && !sameServer(other, replaced)) return other;
    // Windows refuses while another command is reading the old file.
    for (let left = 20; ; left -= 1) {
      try {
        renameSync(temporary, stateFile(plumbDir));
        return null;
      } catch (error) {
        if (left === 0 || !HELD.includes(error.code)) throw error;
      }
      await sleep(20);
    }
  } finally {
    rmSync(temporary, { force: true });
  }
}

// A request to the running server, always to this machine and never through a proxy.
function ask(state, path, { body, method = body === undefined ? "GET" : "POST", signal = AbortSignal.timeout(ASK_MS) } = {}) {
  return new Promise((done, fail) => {
    const sent = body === undefined ? undefined : JSON.stringify(body);
    const outgoing = request(
      {
        host: "127.0.0.1",
        port: state.port,
        method,
        path: `/o/${state.secret}/api/${path}`,
        headers: sent === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(sent) },
        agent: false,
        signal,
      },
      (answer) => {
        const chunks = [];
        answer.on("data", (chunk) => chunks.push(chunk));
        answer.on("error", fail);
        answer.on("end", () => {
          let value = null;
          try {
            value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            // A 404 has no body.
          }
          done({ status: answer.statusCode, value });
        });
      },
    );
    outgoing.on("error", fail);
    outgoing.end(sent);
  });
}

// One look at the server a state file names: "alive", "busy" (something is there but has not answered), "barred" (this
// session may not connect, which says nothing about the server) or "dead".
export async function probe(state, timeoutMs = ALIVE_MS) {
  if (!isRunning(state.pid)) return "dead";
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const { status, value } = await ask(state, "state", { signal });
    // A server error may come from our server in trouble, whose file may name a live share.
    if (status >= 500) return "busy";
    // A reused process id or port does not count: only our server takes the secret and answers with the state.
    return status === 200 && value?.role === "owner" ? "alive" : "dead";
  } catch (error) {
    // A sandbox's answer, not the server's.
    if (["EPERM", "EACCES"].includes(error.code)) return "barred";
    // Anything but a closed port or an answer that is not HTTP may be a live server, whose file must stay.
    const gone = !signal.aborted && (error.code === "ECONNREFUSED" || error.code?.startsWith("HPE_"));
    return gone ? "dead" : "busy";
  }
}

export const isAlive = async (state) => (await probe(state)) === "alive";

const barred = (state) => new CliError(`this session may not connect to the preview server (pid ${state.pid}); it may be running fine`);

// "alive", "barred" or "dead". One that stays busy is an error, never taken for none.
async function waitFor(state, plumbDir) {
  const end = Date.now() + BUSY_MS;
  let result = await probe(state, BUSY_MS);
  while (result === "busy" && Date.now() < end) {
    await sleep(200);
    result = await probe(state, Math.max(end - Date.now(), 1));
  }
  if (result === "busy") {
    throw new CliError(`a preview server is running but not answering (pid ${state.pid}); if none is running, delete ${stateFile(plumbDir)}`);
  }
  return result;
}

// True for a server that answers, false for none. One that cannot be asked is an error too.
async function answers(state, plumbDir) {
  const result = await waitFor(state, plumbDir);
  if (result === "barred") throw barred(state);
  return result === "alive";
}

// Reviewers write these, so nothing in them may steer a terminal or pass for a line of ours.
const clean = (value) =>
  String(value)
    .replace(/\r\n?|[\u2028\u2029]/g, "\n")
    .replace(/\t/g, " ")
    // Among them the tag characters, which spell out text that an agent reads and nobody sees.
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu, "");
const oneLine = (value) => clean(value).replace(/\n/g, " ");
// Every line of theirs carries the bar, which no header line starts with.
const quoted = (text, by) => clean(text).split("\n").map((line) => `${by}| ${line}`);

// Where a comment points. The selector is theirs too: it stays on one line, behind a bar that words of ours come before.
const markerLine = ({ selector, x, y, width }) => {
  const [across, down] = [x, y].map((part) => `${Math.round(Number(part) * 100)}%`);
  return `  marker (${across} across, ${down} down, page ${Math.round(Number(width))} px wide) | ${oneLine(selector)}`;
};

// What a comment's moment holds, in numbers alone: its selectors, names and state are its author's.
function momentLine(value) {
  const moment = readMoment(value);
  if (moment === null) return [];
  const { width, height, dark, y, animations, media, state } = moment;
  const count = ({ length }, one, more) => (length === 0 ? [] : [`${length} ${length === 1 ? one : more}`]);
  const parts = [
    `window ${Math.round(width)}x${Math.round(height)}`, ...(dark ? ["dark"] : []), `scrolled ${Math.round(y)} px down`,
    ...count(animations, "animation", "animations"), ...count(media, "video or sound", "videos or sounds"), ...(state === null ? [] : ["the design's own state"]),
  ];
  return [`  moment (${parts.join(", ")})`];
}

function cleanDeep(value) {
  if (typeof value === "string") return oneLine(value);
  if (Array.isArray(value)) return value.map(cleanDeep);
  return isObject(value) ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, cleanDeep(one)])) : value;
}

const cleanEntry = (entry) => ({ ...entry, author: oneLine(entry.author), text: clean(entry.text), at: oneLine(entry.at) });

// The same for --json, which would otherwise pass some control characters through as they are.
const cleanComment = (comment) => ({
  ...cleanEntry(comment),
  id: oneLine(comment.id),
  seen: { kind: oneLine(comment.seen.kind), number: Number(comment.seen.number) },
  pin: comment.pin && { ...comment.pin, selector: oneLine(comment.pin.selector) },
  moment: cleanDeep(readMoment(comment.moment)),
  replies: comment.replies.map(cleanEntry),
});

export function formatComments(comments) {
  return comments
    .map((comment) => {
      const seen = `${oneLine(comment.seen.kind)} ${oneLine(comment.seen.number)}`;
      const head = `${oneLine(comment.id)} [${oneLine(comment.screen)}] ${oneLine(comment.author)} (${oneLine(comment.via)}, ${seen})`;
      const replies = comment.replies.flatMap((reply) => [`  reply from ${oneLine(reply.author)} (${oneLine(reply.via)}):`, ...quoted(reply.text, "    ")]);
      const marker = comment.pin ? [markerLine(comment.pin)] : [];
      return [`${head}${comment.resolved ? " resolved" : ""}`, ...marker, ...momentLine(comment.moment), ...quoted(comment.text, "  "), ...replies].join("\n");
    })
    .join("\n\n");
}

const print = (line) => process.stdout.write(`${line}\n`);

// Everything under the root is released to reviewers, so it must be a design folder and not the project.
function designRoot(projectDir, given) {
  let root = resolve(projectDir, given);
  const found = statSync(root, { throwIfNoEntry: false });
  if (!found) throw new CliError("there is no design folder or file at that path; give one to serve");
  if (!found.isDirectory()) root = dirname(root);
  const below = relative(realpathSync.native(projectDir), realpathSync.native(root));
  if (below === "") throw new CliError("the project folder itself cannot be served; put the design in a folder of its own");
  if (isAbsolute(below) || below.split(sep)[0] === "..") throw new CliError("the design folder must be inside the project folder");
  const hidden = [".git", ".plumb"];
  if (below.split(sep).some((segment) => hidden.includes(segment.toLowerCase())) || hidden.some((name) => existsSync(join(root, name)))) {
    throw new CliError("a folder that is in or holds .git or .plumb cannot be served");
  }
  return root;
}

async function serve(projectDir, { args, port, foreground }) {
  const plumbDir = ensurePlumbDir(projectDir);
  const running = readState(plumbDir);
  if (running && (await answers(running, plumbDir))) return print(`owner: ${running.url}`);
  const root = designRoot(projectDir, args[0] ?? "design");
  if (foreground) {
    // Started by another serve.
    if (process.connected) leaveFolder();
    await serveHere(projectDir, { plumbDir, root, port, replaced: running });
  } else {
    print(`owner: ${await startServer(projectDir, { plumbDir, root, port })}`);
  }
}

// Windows does not let the user delete a folder that a process works in, and this one stays for hours. It is left only
// now, since what Node loads at its start may be named by a path relative to it.
function leaveFolder() {
  const named = process.env.PLUMB_TUNNEL;
  if (named && /[\\/]/.test(named)) process.env.PLUMB_TUNNEL = resolve(named);
  process.chdir(parse(process.execPath).root);
}

// Runs the server as a process of its own, so that it neither holds up the command's caller nor ends with it.
// Resolves with the owner's link once the server answers.
async function startServer(projectDir, { plumbDir, root, port }) {
  const child = spawn(
    process.execPath,
    [fileURLToPath(import.meta.url), "serve", "--foreground", ...(port === undefined ? [] : ["--port", String(port)]), "--project", projectDir, "--", root],
    // The channel is for the reason of a failure only; unlike a pipe, it does the server no harm when this end closes.
    { detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true },
  );
  let reason;
  let ended = false;
  child.on("message", ({ error }) => (reason = error));
  child.on("error", (error) => {
    reason = error.message;
    ended = true;
  });
  child.on("exit", (status, signal) => {
    reason ??= `its process ended with ${signal ?? `status ${status}`}`;
    ended = true;
  });
  for (const end = Date.now() + START_MS; Date.now() < end; await sleep(50)) {
    // Read before the look at the file, which another server may have written just before this one gave way to it.
    const over = ended && !child.connected;
    const state = readState(plumbDir);
    const found = state && (await probe(state));
    if (found === "alive") {
      if (child.connected) child.disconnect();
      child.unref();
      return state.url;
    }
    if (found === "barred") {
      // Nobody has its link yet, and no command from here could end it later.
      child.kill("SIGKILL");
      throw new CliError("the preview could not start from here: this session may not connect to the preview server");
    }
    if (over) throw new CliError(`the preview could not start: ${reason}`);
  }
  child.kill("SIGKILL");
  throw new CliError(`the preview could not start: its server did not answer within ${START_MS / 1000} seconds`);
}

export async function serveHere(projectDir, { plumbDir, root, port, replaced, checkMs = CHECK_MS }) {
  const tunnel = (options) => startTunnel({ ...options, command: findTunnel(process.env, projectDir) });
  const link = readLink(plumbDir);
  const preview = await createPreview({ projectDir, root, port: port ?? link?.port ?? DEFAULT_PORT, link, tunnel });

  const own = () => sameServer(readState(plumbDir), { secret: preview.ownerSecret, pid: process.pid });
  let ending;
  const end = () =>
    (ending ??= (async () => {
      // Waits for the tunnel, which must not outlive the server.
      await preview.close();
      // Another server's file is left alone, also one that is being written now.
      if (own()) await withLock(plumbDir, () => own() && rmSync(stateFile(plumbDir), { force: true, maxRetries: 5, retryDelay: 20 }));
      process.exit(0);
    })().catch((error) => {
      process.stderr.write(`plumb: the preview did not close cleanly: ${oneLine(error.message)}\n`);
      process.exit(1);
    }));
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, end);
  preview.onIdle(end);
  preview.onStop(end);

  try {
    const state = { pid: process.pid, port: preview.port, secret: preview.ownerSecret, url: preview.ownerUrl };
    for (let other = replaced; (other = await withLock(plumbDir, () => writeState(plumbDir, state, other))); ) {
      if (!(await answers(other, plumbDir))) continue;
      await preview.close();
      return print(`owner: ${other.url}`);
    }
  } catch (error) {
    await preview.close();
    throw error;
  }
  writeLink(plumbDir, { port: preview.port, secret: preview.ownerSecret });
  print(`owner: ${preview.ownerUrl}`);

  // Without its file no command can reach the server, and a share would stay open unseen. Twice in a row, since a file
  // can be unreadable for a moment.
  let missed = 0;
  setInterval(() => {
    missed = own() ? 0 : missed + 1;
    if (missed === 2) end();
  }, checkMs).unref();
}

async function server(projectDir) {
  const plumbDir = join(projectDir, ".plumb");
  const state = readState(plumbDir);
  if (!state || !(await answers(state, plumbDir))) throw new CliError(NO_SERVER, EXIT.noServer);
  return state;
}

async function call(state, path, options) {
  try {
    return await ask(state, path, options);
  } catch {
    throw new CliError("the preview server did not answer");
  }
}

// The server's answer, or an error with the line that goes with its status.
async function expect(state, path, body, failures = {}, method = undefined) {
  const { status, value } = await call(state, path, { body, method });
  if (status < 300) return value;
  const [message, exit] = [failures[value?.error] ?? failures[status] ?? `the preview server answered ${status}`].flat();
  throw new CliError(message, exit);
}

// The hosted preview of this very project, or null.
const hosting = (projectDir) => hostedComments(() => join(projectDir, ".plumb")).active();

async function share(projectDir, { allow, hours }) {
  if (hosting(projectDir)) throw new CliError("the preview is hosted, and reviewers have that link; run unhost first to share it through the tunnel");
  if (!findTunnel(process.env, projectDir)) throw new CliError(NO_TUNNEL, EXIT.noTunnel);
  const state = await server(projectDir);
  const config = tunnelConfig();
  if (config) process.stderr.write(`${oneLine(configWarning(config))}\n`);
  const value = await expect(state, "share", { allow, hours }, {
    "no-release": "nothing is released yet; run release first",
    shared: "the preview is already shared; run unshare first",
    "tunnel-missing": [NO_TUNNEL, EXIT.noTunnel],
    "tunnel-failed": "share failed: the tunnel program gave no public address",
  });
  print(`share: ${value.url}\nends: ${value.endsAt}`);
}

async function change(projectDir, { command, args: [id, text] }) {
  const plumbDir = ensurePlumbDir(projectDir);
  const state = readState(plumbDir);
  // An id is put into an address, so one that cannot be a comment's is turned away here.
  if (!/^[\w-]+$/.test(id)) throw new CliError(NO_COMMENT);
  // Where the server cannot be asked, the file is written directly: it reads the comments afresh for each request.
  if (state && (await waitFor(state, plumbDir)) === "alive") {
    const failures = { "hosted-offline": new HostingError("offline").message, 404: NO_COMMENT, 400: "a reply must be 1 to 2000 characters", 413: "a reply must be 1 to 2000 characters", full: "the comment takes no more replies" };
    if (command === "reply") await expect(state, `agent/replies/${id}`, { text }, failures);
    else if (command === "resolve") await expect(state, `comments/${id}/resolve`, { resolved: true }, failures);
    else await expect(state, `comments/${id}`, undefined, failures, "DELETE");
  } else {
    const { change: apply } = hostedComments(() => plumbDir);
    if (command === "reply") await apply("POST", `${id}/replies`, { text }, () => addReply(plumbDir, id, { author: "Plumb", via: "agent", text }));
    else if (command === "resolve") await apply("POST", `${id}/resolve`, { resolved: true }, () => setResolved(plumbDir, id, true));
    else if (!(await apply("DELETE", id, undefined, () => removeComment(plumbDir, id)))) throw new CliError(NO_COMMENT);
  }
  print(`${DONE[command]}: ${id}`);
}

// The commands for a server that does not end when asked. A signal it can answer comes first, since only then does it
// end its tunnel; Windows has none, but can end the whole process tree.
export function howToEnd({ pid, port }, platform) {
  if (platform === "win32") return `taskkill /PID ${pid} /T /F`;
  return (
    `kill ${pid}; if it is still there after 10 seconds: kill -9 ${pid}, and then` +
    ` pkill -f 'tunnel --url http://127.0.0.1:${port}( |$)', since its tunnel program (cloudflared) can go on sharing`
  );
}

// Asked of a busy server too: one that fails at everything else may still be able to end.
async function stop(projectDir) {
  const plumbDir = join(projectDir, ".plumb");
  const state = readState(plumbDir);
  const found = state ? await probe(state, BUSY_MS) : "dead";
  if (found === "dead") throw new CliError(NO_SERVER, EXIT.noServer);
  if (found === "barred") throw barred(state);
  const end = Date.now() + STOP_MS;
  // No answer proves nothing, since the server may have ended before it was read. A refusal does.
  const { status } = await ask(state, "stop", { body: {}, signal: AbortSignal.timeout(STOP_MS) }).catch(() => ({ status: 0 }));
  // The file goes once the server and its tunnel have ended.
  while (sameServer(readState(plumbDir), state)) {
    if (status >= 300 || Date.now() > end) {
      throw new CliError(
        `the preview server did not stop; to end it by its process id: ${howToEnd(state, process.platform)}.` +
          ` If that process is another program, delete ${stateFile(plumbDir)} instead`,
      );
    }
    await sleep(50);
  }
  print("stopped");
  const online = hosting(projectDir);
  if (online) print(`the hosted page stays online until ${new Date(online.ends).toISOString()}; unhost removes it`);
}

const RUN = {
  serve,
  share,
  stop,
  reply: change,
  resolve: change,
  remove: change,
  async release(projectDir) {
    const value = await expect(await server(projectDir), "release", {}, {
      404: "release failed: the design folder does not exist",
      linked: `release failed: a link leads to ${join(projectDir, ".plumb", "released")}, or it is no folder; remove that and release again`,
    });
    print(`released: ${value.release}`);
    const online = hosting(projectDir);
    if (!online) return;
    try {
      await uploadRelease(online, join(projectDir, ".plumb"), value.release);
    } catch (error) {
      const said = error.code === "offline" ? "the hosted preview still shows the version before" : "this version is not online";
      throw new CliError(`${said}: ${error.message}`);
    }
    print(`hosted: ${value.release}`);
  },
  async unshare(projectDir) {
    const value = await expect(await server(projectDir), "unshare", {});
    if (value.share) throw new CliError("the tunnel program did not stop; the preview may still be shared");
    print("share: none");
  },
  async host(projectDir, options) {
    const plumbDir = ensurePlumbDir(projectDir);
    const state = readState(plumbDir);
    if (state && (await probe(state)) === "alive" && (await expect(state, "state")).share) {
      throw new CliError("the preview is shared through the tunnel; run unshare first, so that reviewers have one link");
    }
    const record = await host(projectDir, plumbDir, options);
    const links = hostLinks(record);
    print(`host: ${links.host}\nreviewers: ${links.reviewers}\nends: ${new Date(record.ends).toISOString()}`);
  },
  async unhost(projectDir, options) {
    if (options.find) return print((await findHosted(projectDir, options)).join("\n") || "no hosted previews");
    if (options.name) {
      await deleteByName(projectDir, options);
      return print(`deleted: ${options.name}`);
    }
    await unhost(projectDir, ensurePlumbDir(projectDir), options);
    print("hosted: none");
  },
  async status(projectDir) {
    const online = await hostedLines(join(projectDir, ".plumb"));
    let state;
    try {
      state = await server(projectDir);
    } catch (error) {
      // A hosted preview needs no server here. The skills go by this line, so it is said all the same.
      if (online.length === 0 || error.exit !== EXIT.noServer) throw error;
      return print([NONE_RUNS, ...online].join("\n"));
    }
    const value = await expect(state, "state");
    const share = value.share ? `${value.share.url}\nends: ${value.share.endsAt}` : "none";
    print([`owner: ${state.url}`, `share: ${share}`, `release: ${value.release}`, ...online].join("\n"));
  },
  async comments(projectDir, { all, json }) {
    const plumbDir = ensurePlumbDir(projectDir);
    try {
      await hostedComments(() => plumbDir).pull();
    } catch (error) {
      process.stderr.write(`${oneLine(error.message)}; these are the comments as last fetched\n`);
    }
    const comments = listComments(plumbDir, { all });
    if (json) print(JSON.stringify(comments.map(cleanComment), null, 2));
    else print(formatComments(comments) || "no comments");
  },
  // A picture of what a comment's author saw, or of the same moment in the design as it is now.
  async look(projectDir, { args: [id, folder], now }) {
    const state = await server(projectDir);
    // The id becomes a part of a file name, and the comment files can come with a cloned project.
    const comment = parseName(id) && listComments(ensurePlumbDir(projectDir), { all: true }).find((one) => one.id === id);
    if (!comment) throw new CliError(NO_COMMENT);
    const moment = readMoment(comment.moment);
    if (moment === null) throw new CliError("that comment has no moment: it was written before Plumb 0.9.0 or in a tab open since then, or the design did not answer");
    const { screen, seen } = comment;
    const { screens, releases } = await expect(state, `state?${new URLSearchParams({ screen })}`);
    const older = !now && seen.kind === "release";
    if (older && !releases.includes(seen.number)) throw new CliError("the version that comment was written on is no longer kept; add --now for the same view in the design as it is");
    if (!older && !screens.includes(screen)) throw new CliError(`the design has no screen ${screen} any more`);
    const browser = findBrowser();
    if (browser === null) throw new CliError("no Chrome, Edge or Chromium found; set PLUMB_BROWSER to a browser's path");
    const address = `${state.url}#${new URLSearchParams({ screen, look: id, ...(now && { now: "1" }) })}`;
    const size = [Math.round(moment.width), Math.round(moment.height)];
    const file = join(resolve(folder), `${now ? `${id}-now` : id}-${size.join("x")}.png`);
    // The page says so itself, once the design stands at the moment.
    const shown = await photograph(browser, address, file, size, "document.body?.dataset.shown");
    if (!shown) throw new CliError("the design did not come to that view in time; try again");
    print(`look: ${file}`);
    if (shown !== "whole") print("  not all of the view came back: the page is shorter, or a part or a video of it is missing");
  },
};

async function main(argv) {
  try {
    const options = parseArgs(argv);
    await RUN[options.command](resolve(options.project ?? "."), options);
  } catch (error) {
    const message = error instanceof StoreError && error.code === "not-found" ? NO_COMMENT : error.message;
    process.stderr.write(`${oneLine(message)}\n`);
    // A server started by another serve has no output of its own, and tells that one.
    if (process.connected) process.send({ error: oneLine(message) });
    if (error instanceof UsageError) process.stderr.write(`${USAGE}\n`);
    process.exitCode = error.exit ?? 1;
  }
}

if (isMain(import.meta.url)) await main(process.argv.slice(2));
