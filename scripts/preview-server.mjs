// The preview's web server: a design folder behind two secret links, the owner's (live) and the reviewers' (released).
// Requests may come from the internet through a tunnel, so everything in one is untrusted.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, createReadStream, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, statSync, watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { finished, pipeline, Readable } from "node:stream";

import { FRAME_CSP, framePage, injectPointer, pageStamp } from "./preview-page.mjs";
import { hostedComments, HostingError } from "./preview-hosting.mjs";
import { BODY_LIMIT, COMMON_HEADERS, HTML, HttpError, PAGE_LIMIT, RAW_HEADERS, REVIEWER_POSTS, REVIEWER_WINDOW_MS, STORE_STATUS, typeOf, TYPES } from "./preview-serving.mjs";
import { addComment, addReply, ensurePlumbDir, folderKey, loadScreen, removeComment, screenName, setResolved, StoreError } from "./preview-store.mjs";
import { createShare, startTunnel, TunnelError } from "./preview-tunnel.mjs";

const HOST = "127.0.0.1";
// How long a sender that was refused may go on sending before the connection is closed on it.
const LINGER_MS = 2000;
// And how much it may still send: reading on without end would let a flood keep the server busy.
const DRAIN_LIMIT = 1024 * 1024;
const CONNECTIONS = 128;
const WATCH_DEBOUNCE_MS = 150;
const RELEASES_KEPT = 10;
// A release is copied under this name first, which is none of a release.
const UNFINISHED = "unfinished-";
const IDLE_CHECK_MS = 60_000;
const TUNNEL_ANSWERS = {
  invalid: [400, "invalid"],
  shared: [409, "shared"],
  missing: [503, "tunnel-missing"],
  timeout: [502, "tunnel-failed"],
  exited: [502, "tunnel-failed"],
};

const notFound = () => new HttpError(404, "not-found");
const newSecret = () => randomBytes(16).toString("base64url");

function sameSecret(given, expected) {
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}

// The real path of something under the root, or null. Checked after links and Windows short names are resolved, so
// neither can lead out of the folder or to a dot file.
function inside(root, path) {
  try {
    const real = realpathSync.native(path);
    const below = relative(realpathSync.native(root), real);
    const allowed = below !== "" && !isAbsolute(below) && below.split(sep).every((segment) => !segment.startsWith("."));
    return allowed ? real : null;
  } catch {
    return null;
  }
}

const isFile = (path) => path !== null && (statSync(path, { throwIfNoEntry: false })?.isFile() ?? false);

// The file a raw address names, decoded once, or null.
function rawFile(root, address) {
  let segments;
  try {
    segments = decodeURIComponent(address).split("/");
  } catch {
    return null;
  }
  if (segments.some((segment) => segment === "" || segment.startsWith(".") || /[\\:]/.test(segment))) return null;
  const path = inside(root, join(root, ...segments));
  return isFile(path) ? path : null;
}

function screensIn(root) {
  try {
    return readdirSync(root)
      .filter((name) => screenName(name) !== null && isFile(inside(root, join(root, name))))
      .map(screenName)
      .sort();
  } catch {
    return [];
  }
}

// Copies what the server would serve and nothing else. A link is followed, except to a folder it sits in.
function copyDesign(root, from, to, parents = []) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const source = inside(root, join(from, name));
    if (source === null || name.startsWith(".")) continue;
    if (isFile(source)) copyFileSync(source, join(to, name));
    else if (statSync(source).isDirectory() && !parents.includes(source)) copyDesign(root, source, join(to, name), [...parents, source]);
  }
}

// A cloned project can hold a link in the place of a folder of Plumb's, and what it leads to is nobody's release.
function isOwnFolder(path) {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

function releaseNumbers(releasedDir) {
  try {
    return readdirSync(releasedDir)
      .filter((name) => /^[1-9]\d{0,8}$/.test(name) && isOwnFolder(join(releasedDir, name)))
      .map(Number)
      .sort((a, b) => b - a);
  } catch {
    return [];
  }
}

// The number of the newest release, or 0.
export function lastRelease(plumbDir) {
  const releasedDir = join(plumbDir, "released");
  return isOwnFolder(plumbDir) && isOwnFolder(releasedDir) ? (releaseNumbers(releasedDir)[0] ?? 0) : 0;
}

// Windows refuses to rename a folder while another program, such as a virus scanner, reads a file in it.
function renameFolder(from, to) {
  for (let left = 20; ; left -= 1) {
    try {
      return renameSync(from, to);
    } catch (error) {
      if (left === 0 || !["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
}

async function readPage(file) {
  try {
    if (statSync(file).size <= PAGE_LIMIT) return injectPointer(await readFile(file, "utf8"));
  } catch {
    throw notFound();
  }
  throw new HttpError(413, "too-large");
}

async function openFile(file) {
  const stream = createReadStream(file);
  try {
    await once(stream, "open");
  } catch {
    throw notFound();
  }
  return stream;
}

function readBody(req) {
  return new Promise((done, fail) => {
    const chunks = [];
    let size = 0;
    const collect = (chunk) => {
      size += chunk.length;
      if (size <= BODY_LIMIT) return void chunks.push(chunk);
      req.off("data", collect);
      fail(new HttpError(413, "too-large"));
    };
    req.on("data", collect);
    req.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => fail(new HttpError(400, "invalid")));
  });
}

// An empty body reads as an empty object: a release needs none, and every other post then fails its own checks.
function parseBody(raw) {
  let body;
  try {
    body = raw === "" ? {} : JSON.parse(raw);
  } catch {
    throw new HttpError(400, "invalid");
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "invalid");
  return body;
}

// Closing while bytes are unread resets the connection, which can lose the answer. So the answer goes out whole, and
// the connection closes once the rest has been read and dropped, or after a short wait. A flood is cut off.
function answerEarly(req, res, status, headers, body = "") {
  res.writeHead(status, { ...headers, "Content-Length": Buffer.byteLength(body), Connection: "close" });
  res.flushHeaders();
  res.write(body);
  const timer = setTimeout(() => res.end(), LINGER_MS);
  finished(req, () => {
    clearTimeout(timer);
    res.end();
  });
  let drained = 0;
  req.on("data", (chunk) => {
    drained += chunk.length;
    if (drained > DRAIN_LIMIT) req.socket.destroy();
  });
  req.resume();
}

// Watches a folder and calls back once a burst of changes is over. Returns null where it cannot be watched.
function watchFolder(folder, onChange, onLost) {
  const seen = (_event, name) => {
    // The preview's own files are under a dot folder, which may lie inside the design's.
    if (!name || !name.split(/[\\/]/).some((segment) => segment.startsWith("."))) onChange();
  };
  for (const recursive of [true, false]) {
    try {
      const watcher = watch(folder, { recursive, persistent: false }, seen);
      watcher.on("error", () => onLost(watcher));
      return watcher;
    } catch {
      // Tried again without the subfolders.
    }
  }
  return null;
}

// The names, sizes and times of the files in a folder as one text, which differs after any change to them.
function contentsKey(folder) {
  const parts = [];
  const look = (path, listed) => {
    if (listed) {
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        if (!entry.name.startsWith(".")) look(join(path, entry.name), entry.isDirectory());
      }
    }
    const found = statSync(path, { bigint: true, throwIfNoEntry: false });
    // A folder's own time also changes with its dot files, which do not count.
    parts.push(found?.isFile() ? `${path}|${found.ino}|${found.size}|${found.mtimeNs}` : path);
  };
  try {
    look(folder, true);
  } catch {
    parts.push("unreadable");
  }
  return parts.join("\n");
}

function listen(server, port) {
  return new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, HOST, () => {
      server.off("error", fail);
      done();
    });
  });
}

function isFolderWithin(parent, folder) {
  try {
    const below = relative(realpathSync.native(parent), realpathSync.native(folder));
    return !isAbsolute(below) && below.split(sep)[0] !== ".." && statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

function checkOptions({ projectDir, root, port, idleMs }) {
  if (typeof idleMs !== "number") throw new TypeError("idleMs must be a number of milliseconds");
  if (!Number.isFinite(idleMs) || idleMs <= 0) throw new RangeError("idleMs must be more than 0 and finite");
  if (!Number.isInteger(port)) throw new TypeError("port must be a whole number");
  if (port < 0 || port > 65535) throw new RangeError("port must be from 0 to 65535");
  if (typeof root !== "string" || root === "") throw new TypeError("root must be the path of the design folder");
  if (!isFolderWithin(projectDir, resolve(projectDir, root))) {
    throw new RangeError("root must be an existing folder, the project folder or one inside it");
  }
}

// The Host names that mean this machine. A client leaves the port out when it is 80.
export const localHosts = (port) => [HOST, "localhost", "[::1]"].flatMap((name) => (port === 80 ? [`${name}:80`, name] : [`${name}:${port}`]));

export async function createPreview({ projectDir, root, port = 4400, link = null, idleMs = 12 * 3600e3, now = Date.now, tunnel = startTunnel }) {
  checkOptions({ projectDir, root, port, idleMs });
  const designDir = resolve(projectDir, root);
  // Asked for at each use, since the user may delete the folder while the server runs.
  const plumbDir = () => ensurePlumbDir(projectDir);
  const releasedDir = join(plumbDir(), "released");
  const ownReleases = () => isOwnFolder(plumbDir()) && isOwnFolder(releasedDir);
  let ownerSecret = newSecret();
  // Revisions count from 1 again in the next server, which can have the same link.
  const run = newSecret();
  const reviewerSecret = newSecret();
  const idleCallbacks = [];
  const stopCallbacks = [];
  const hosted = hostedComments(plumbDir);
  let releaseNumber = lastRelease(plumbDir());
  let revision = 1;
  let reviewerPosts = [];
  let lastRequest = now();
  let watcher = null;
  let watchedKey = folderKey(designDir);
  let contents = contentsKey(designDir);
  let debounce;

  function changed() {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      // A system may report a change late or twice, above all to a watcher that has just started.
      const found = contentsKey(designDir);
      if (found === contents) return;
      contents = found;
      revision += 1;
      // On Linux Node watches each file and not its name, and would miss a later write to a file that was replaced.
      // Nothing is lost in between: whoever asks for this revision reads the files after this.
      watcher?.close();
      watcher = null;
      keepWatching();
    }, WATCH_DEBOUNCE_MS).unref();
  }

  function keepWatching() {
    const key = folderKey(designDir);
    if (key !== watchedKey) {
      watcher?.close();
      watcher = null;
      watchedKey = key;
      contents = contentsKey(designDir);
      revision += 1;
    }
    if (watcher === null && key !== null) {
      watcher = watchFolder(designDir, changed, (lost) => {
        lost.close();
        if (watcher === lost) watcher = null;
      });
    }
  }

  function release() {
    if (folderKey(designDir) === null) throw new StoreError("not-found", "the design folder does not exist");
    if (isOwnFolder(plumbDir()) && !lstatSync(releasedDir, { throwIfNoEntry: false })) mkdirSync(releasedDir);
    if (!ownReleases()) throw new HttpError(409, "linked");
    let number = releaseNumber + 1;
    while (lstatSync(join(releasedDir, String(number)), { throwIfNoEntry: false })) number += 1;
    // Whole or not there at all: a server killed while it copies leaves no half release to be shown.
    const copy = mkdtempSync(join(releasedDir, UNFINISHED));
    try {
      copyDesign(designDir, designDir, copy);
      renameFolder(copy, join(releasedDir, String(number)));
      releaseNumber = number;
    } finally {
      clearReleases();
    }
    return number;
  }

  function clearReleases() {
    const unfinished = readdirSync(releasedDir).filter((name) => name.startsWith(UNFINISHED));
    for (const old of [...unfinished, ...releaseNumbers(releasedDir).slice(RELEASES_KEPT)]) {
      try {
        rmSync(join(releasedDir, String(old)), { recursive: true, force: true });
      } catch {
        // Still open somewhere; the next release tries again.
      }
    }
  }

  // Reviewers see releases only, so there is nothing to share before the first one.
  async function share(options) {
    if (releaseNumber === 0) throw new HttpError(409, "no-release");
    return sharing.start(options);
  }

  const unshare = () => sharing.stop();

  // Null when there is no such release that is Plumb's own. Looked at each time, as the folder may be swapped.
  function releaseDir(number) {
    if (!Number.isInteger(number) || number < 1 || !ownReleases()) return null;
    const release = join(releasedDir, String(number));
    return isOwnFolder(release) ? release : null;
  }

  const servedDir = (role) => (role === "owner" ? designDir : releaseDir(releaseNumber));

  // The releases a screen's comments can be opened in, newest first.
  function releasesWith(screen) {
    if (screenName(`${screen}.html`) !== screen || !ownReleases()) return [];
    return releaseNumbers(releasedDir).filter((number) => {
      const release = join(releasedDir, String(number));
      return isFile(inside(release, join(release, `${screen}.html`)));
    });
  }

  function state(role, query) {
    hosted.refresh();
    const screens = screensIn(servedDir(role));
    const screen = new URLSearchParams(query).get("screen");
    const releases = role === "owner" ? releasesWith(screen) : [];
    // An older release can still show a screen that is no longer in the design.
    const comments = screens.includes(screen) || releases.length > 0 ? loadScreen(plumbDir(), screen).comments : [];
    const page = pageStamp({ role });
    if (role === "reviewer") return { role, page, run, revision: releaseNumber, screens, comments };
    return { role, page, run, revision, screens, comments, share: sharing.current(), release: releaseNumber, releases };
  }

  function comment(role, { screen, author, text, pin, moment, release }) {
    if (typeof screen !== "string") throw new HttpError(400, "invalid");
    if (!screensIn(servedDir(role)).includes(screen)) throw notFound();
    // The owner may be looking at an older release, opened from a comment on it. A reviewer sees the last one only.
    const older = role === "owner" && release !== undefined;
    if (older && releaseDir(release) === null) throw new HttpError(400, "invalid");
    const seen = role === "owner" && !older ? { kind: "revision", number: revision } : { kind: "release", number: older ? release : releaseNumber };
    const here = () => addComment(plumbDir(), screen, { author, via: role, text, seen, pin, moment });
    return role === "owner" ? hosted.change("POST", "add", { screen, author, text, seen, pin, moment }, here) : here();
  }

  const posts = [
    { path: /^api\/comments$/, status: 201, run: comment },
    { path: /^api\/comments\/([\w-]+)\/replies$/, status: 201, ownerOnly: true, run: (role, { author, text }, id) => hosted.change("POST", `${id}/replies`, { author, via: role, text }, () => addReply(plumbDir(), id, { author, via: role, text })) },
    { path: /^api\/comments\/([\w-]+)\/resolve$/, status: 200, ownerOnly: true, run: (_role, { resolved }, id) => hosted.change("POST", `${id}/resolve`, { resolved }, () => setResolved(plumbDir(), id, resolved)) },
    { path: /^api\/release$/, status: 200, ownerOnly: true, run: () => ({ release: release() }) },
    { path: /^api\/share$/, status: 200, ownerOnly: true, run: (_role, { allow, hours }) => share({ allow, hours }) },
    { path: /^api\/unshare$/, status: 200, ownerOnly: true, run: () => (unshare(), { share: sharing.current() }) },
    // Only asks: whoever started the server closes it.
    { path: /^api\/stop$/, status: 200, ownerOnly: true, stops: true, run: () => ({}) },
    { path: /^api\/agent\/replies\/([\w-]+)$/, status: 201, ownerOnly: true, run: (_role, { text }, id) => hosted.change("POST", `${id}/replies`, { text }, () => addReply(plumbDir(), id, { author: "Plumb", via: "agent", text })) },
  ];

  function countReviewerPost() {
    const time = now();
    reviewerPosts = reviewerPosts.filter((at) => time - at < REVIEWER_WINDOW_MS);
    if (reviewerPosts.length >= REVIEWER_POSTS) throw new HttpError(429, "too-fast");
    reviewerPosts.push(time);
  }

  async function answerPost(req, role, path) {
    const route = posts.find((one) => one.path.test(path) && (role === "owner" || !one.ownerOnly));
    if (!route) throw notFound();
    const type = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") throw new HttpError(415, "unsupported-type");
    if (role === "reviewer") countReviewerPost();
    const body = parseBody(await readBody(req));
    const result = json(route.status, await route.run(role, body, route.path.exec(path)[1]));
    return route.stops ? { ...result, after: stopAsked } : result;
  }

  function stopAsked() {
    for (const callback of stopCallbacks) callback();
  }

  async function answerRaw(folder, address) {
    const file = folder && rawFile(folder, address);
    if (!file) throw notFound();
    const type = typeOf(file);
    const body = await (type === HTML ? readPage(file) : openFile(file));
    return { status: 200, headers: { ...RAW_HEADERS, "Content-Type": type }, body };
  }

  function answerPage(role) {
    const nonce = newSecret();
    const headers = { "Content-Type": HTML, "Content-Security-Policy": FRAME_CSP(nonce), "X-Frame-Options": "DENY" };
    return { status: 200, headers, body: framePage({ role, nonce }) };
  }

  const json = (status, value) => ({ status, headers: { "Content-Type": TYPES[".json"] }, body: JSON.stringify(value) });

  async function answer(req) {
    const [address, query = ""] = req.url.split(/\?(.*)/s);
    const [, letter, secret, path] = /^\/([or])\/([^/]+)\/(.*)$/s.exec(address) ?? [];
    if (!letter || !sameSecret(secret, letter === "o" ? ownerSecret : reviewerSecret)) throw notFound();
    const role = letter === "o" ? "owner" : "reviewer";
    if (role === "owner" && !ownerHosts.includes(req.headers.host?.toLowerCase())) throw notFound();
    // Only a request with a link's secret counts, so strangers trying addresses do not keep a forgotten server up.
    lastRequest = now();
    keepWatching();
    if (req.method === "POST") return answerPost(req, role, path);
    if (req.method === "DELETE" && role === "owner") {
      const id = /^api\/comments\/([\w-]+)$/.exec(path)?.[1];
      if (!id || !(await hosted.change("DELETE", id, undefined, () => removeComment(plumbDir(), id)))) throw notFound();
      return { status: 204 };
    }
    if (req.method !== "GET") throw notFound();
    if (path === "") return answerPage(role);
    if (path === "api/state") return json(200, state(role, query));
    if (path.startsWith("raw/")) return answerRaw(servedDir(role), path.slice("raw/".length));
    const [, release, file] = /^released\/([1-9]\d{0,8})\/raw\/(.*)$/s.exec(path) ?? [];
    // Older releases stay the owner's: one may hold what was taken out before the next.
    if (release && role === "owner") return answerRaw(releaseDir(Number(release)), file);
    throw notFound();
  }

  function answerError(error) {
    if (error instanceof TunnelError) {
      const [status, code] = TUNNEL_ANSWERS[error.code];
      return json(status, { error: code });
    }
    if (error instanceof HostingError) {
      const refused = Object.hasOwn(STORE_STATUS, error.code);
      return json(refused ? STORE_STATUS[error.code] : 502, { error: refused ? error.code : "hosted-offline" });
    }
    const status = error instanceof StoreError ? STORE_STATUS[error.code] : error instanceof HttpError ? error.status : undefined;
    if (status === undefined) throw error;
    return status === 404 ? { status } : json(status, { error: error.code });
  }

  async function respond(req, res) {
    const { status, headers, body, after } = await answer(req).catch(answerError);
    // Run once the answer is out, or the client is gone: closing the server earlier would cut the answer off.
    if (after) finished(res, after);
    // The client may have left meanwhile, and a pipeline to a closed answer throws.
    if (req.socket.destroyed || res.destroyed) {
      if (body instanceof Readable) body.destroy();
      return;
    }
    const sent = { ...COMMON_HEADERS, ...headers };
    if (!req.complete && !(body instanceof Readable)) return void answerEarly(req, res, status, sent, body);
    res.writeHead(status, sent);
    // Closes the file when the client leaves, and drops the client when the file cannot be read to its end.
    if (body instanceof Readable) pipeline(body, res, () => {});
    else res.end(body);
  }

  // The last stop for any error: one that escaped from here would end the process.
  function giveUp(req, res, error) {
    try {
      process.stderr.write(`plumb: the preview could not answer a request: ${String(error?.message ?? error).replace(/\s+/g, " ")}\n`);
      if (res.headersSent) return void req.socket.destroy();
      const { status, headers, body } = json(500, { error: "server" });
      res.writeHead(status, { ...COMMON_HEADERS, ...headers });
      res.end(body);
    } catch {
      req.socket.destroy();
    }
  }

  const server = createServer((req, res) => {
    // No socket yet means the answer before it is unfinished. Browsers never send ahead like this, and a client that
    // does could have the server hold a page for each request.
    if (res.socket === null) req.socket.destroy();
    else respond(req, res).catch((error) => giveUp(req, res, error));
  });
  server.maxConnections = CONNECTIONS;

  try {
    await listen(server, port);
  } catch (error) {
    // EACCES: Windows sets ranges of ports aside and refuses them this way.
    if (port === 0 || !["EADDRINUSE", "EACCES"].includes(error.code)) throw error;
    await listen(server, 0);
  }
  const { address, port: actualPort } = server.address();
  // On another port the old secret stays unused: a page left open has perhaps sent it to the program that has the port.
  if (link?.port === actualPort) ownerSecret = link.secret;
  // A tunnel passes on the public host name, so an owner's link that leaks is of no use from outside.
  const ownerHosts = localHosts(actualPort);
  // The idle limit starts afresh when a share ends, as if a request had just come.
  const onEnd = () => (lastRequest = now());
  const sharing = createShare({ port: actualPort, reviewerSecret, now, tunnel, onEnd });
  keepWatching();

  const idleTimer = setInterval(() => {
    // A live share has its own limit. Asked first, since asking ends an overdue one and restarts the idle clock.
    if (sharing.current() || now() - lastRequest < idleMs) return;
    clearInterval(idleTimer);
    for (const callback of idleCallbacks) callback();
  }, Math.min(idleMs, IDLE_CHECK_MS)).unref();

  function close() {
    clearInterval(idleTimer);
    clearTimeout(debounce);
    const unshared = sharing.close();
    watcher?.close();
    watcher = null;
    const shut = new Promise((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
    return Promise.all([shut, unshared]).then(() => {});
  }

  return {
    address,
    port: actualPort,
    ownerSecret,
    reviewerSecret,
    ownerUrl: `http://${address}:${actualPort}/o/${ownerSecret}/`,
    release,
    share,
    unshare,
    close,
    onIdle: (callback) => idleCallbacks.push(callback),
    onStop: (callback) => stopCallbacks.push(callback),
    get revision() {
      return revision;
    },
    get releaseNumber() {
      return releaseNumber;
    },
  };
}
