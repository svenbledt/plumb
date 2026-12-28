// The preview at Cloudflare: a Worker that checks the links, and one Durable Object with the released files and the
// comments. It runs there as it is, with no build step, so it and all it imports use nothing of Node's.
import { invalid, LIMITS, makeComment, markResolved, parseScreen, pushReply, screenName, StoreError } from "./comment-rules.mjs";
import { FRAME_CSP, framePage, injectPointer, pageStamp } from "./preview-page.mjs";
import { BODY_LIMIT, COMMON_HEADERS, HTML, HttpError, PAGE_LIMIT, RAW_HEADERS, REVIEWER_POSTS, REVIEWER_WINDOW_MS, STORE_STATUS, typeOf, TYPES } from "./preview-serving.mjs";

const MB = 1024 * 1024;
const DAY_MS = 24 * 3600e3;
// A stored value may hold 2 MB, and one call may name 128 keys.
export const HOSTED = Object.freeze({ part: MB, release: 100 * MB, files: 1000, path: 300, days: 60, keepMs: 14 * DAY_MS });
const KEYS_PER_CALL = 128;
const AGENT_BODY_LIMIT = 2 * MB;
const ROLES = { o: "owner", r: "reviewer", f: "files" };
const HEADERS = { ...COMMON_HEADERS, "X-Robots-Tag": "noindex" };

const notFound = () => new HttpError(404, "not-found");
const isPerson = (role) => role === "owner" || role === "reviewer";

function reply(status, body = null, headers = {}) {
  return new Response(body, { status, headers: { ...HEADERS, ...headers } });
}
const json = (status, value) => reply(status, JSON.stringify(value), { "Content-Type": TYPES[".json"] });

function answerError(error) {
  const status = error instanceof StoreError ? STORE_STATUS[error.code] : error instanceof HttpError ? error.status : 500;
  if (status === 404) return reply(404);
  if (status === 500) console.error("the preview could not answer a request:", error);
  return json(status, { error: status === 500 ? "server" : error.code });
}

function randomText(length = 16) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// ---------- the Worker ----------

function readKeys(env) {
  try {
    const keys = JSON.parse(env.KEYS);
    return ["owner", "reviewer", "files", "agent"].every((name) => typeof keys[name] === "string" && keys[name] !== "") ? keys : null;
  } catch {
    return null;
  }
}

// Looks at every character, so the time it takes says nothing about how much of a guess is right.
function sameText(given, expected) {
  let difference = given.length ^ expected.length;
  for (let n = 0; n < given.length; n += 1) difference |= given.charCodeAt(n) ^ expected.charCodeAt(n % expected.length);
  return difference === 0;
}

// Who asks and for what, or null for a stranger.
function identify(request, keys) {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith("/a/")) {
    const given = /^Bearer (\S+)$/.exec(request.headers.get("Authorization") ?? "")?.[1] ?? "";
    return sameText(given, keys.agent) ? { role: "agent", path: pathname.slice("/a/".length) } : null;
  }
  const [, letter, secret, path] = /^\/([orf])\/([^/]+)\/(.*)$/s.exec(pathname) ?? [];
  const role = ROLES[letter];
  return role && sameText(secret, keys[role]) ? { role, path } : null;
}

async function readBody(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) throw new HttpError(413, "too-large");
    chunks.push(chunk);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

function answerPage(role, keys) {
  const nonce = randomText();
  const headers = { "Content-Type": HTML, "Content-Security-Policy": FRAME_CSP(nonce), "X-Frame-Options": "DENY" };
  return reply(200, framePage({ role, nonce, files: `/f/${keys.files}/`, hosted: true }), headers);
}

export default {
  async fetch(request, env, ctx) {
    try {
      const keys = readKeys(env);
      const asked = keys && identify(request, keys);
      if (!asked) throw notFound();
      const { role, path } = asked;
      const { method, url } = request;
      if (isPerson(role) && path === "" && method === "GET") return answerPage(role, keys);
      const init = { method };
      if (method === "POST" || method === "PUT") {
        init.body = await readBody(request, role === "agent" ? AGENT_BODY_LIMIT : BODY_LIMIT);
        init.headers = { "Content-Type": request.headers.get("Content-Type") ?? "" };
      }
      // The object is reached through here alone, so it takes the role as given.
      return await ctx.exports.HostedPreview.getByName("preview").fetch(`https://preview/${role}/${path}${new URL(url).search}`, init);
    } catch (error) {
      return answerError(error);
    }
  },
};

// ---------- the object ----------

const partCount = ({ size }) => Math.ceil(size / HOSTED.part);
const partKeys = (kind, { id, files }) => files.flatMap((file, index) => Array.from({ length: partCount(file) }, (_, part) => `${kind}/${id}/${index}/${part}`));
// Whether a file of a release can be served under its name.
export const plainPath = (path) =>
  typeof path === "string" && path.length <= HOSTED.path && path.split("/").every((part) => part !== "" && !part.startsWith(".") && !/[\\:]/.test(part));

const screensOf = (release) => (release?.files ?? []).map(({ path }) => screenName(path)).filter((name) => name !== null).sort();

function checkFiles(files) {
  if (!Array.isArray(files)) throw invalid("a release needs its files");
  if (files.length > HOSTED.files) throw new HttpError(413, "too-many-files");
  const seen = new Set();
  let total = 0;
  for (const { path, size } of files.map((file) => file ?? {})) {
    if (!plainPath(path) || seen.has(path) || !Number.isInteger(size) || size < 0) throw invalid("a file of the release is not valid");
    seen.add(path);
    total += size;
  }
  if (total > HOSTED.release) throw new HttpError(413, "too-large");
  return files.map(({ path, size }) => ({ path, size }));
}

async function readJson(request) {
  const type = (request.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw new HttpError(415, "unsupported-type");
  let body;
  try {
    const raw = await request.text();
    body = raw === "" ? {} : JSON.parse(raw);
  } catch {
    throw invalid("not JSON");
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw invalid("not an object");
  return body;
}

export class HostedPreview {
  constructor(ctx) {
    this.storage = ctx.storage;
  }

  routes = [
    { method: "GET", path: /^api\/state$/, roles: ["owner", "reviewer"], run: (asked) => this.state(asked) },
    { method: "POST", path: /^api\/comments$/, roles: ["owner", "reviewer"], run: (asked) => this.comment(asked) },
    { method: "POST", path: /^api\/comments\/([\w-]+)\/replies$/, roles: ["owner"], run: (asked) => this.answerComment(asked, { via: "owner" }) },
    { method: "POST", path: /^api\/comments\/([\w-]+)\/resolve$/, roles: ["owner"], run: (asked) => this.resolve(asked) },
    { method: "DELETE", path: /^api\/comments\/([\w-]+)$/, roles: ["owner"], run: (asked) => this.remove(asked) },
    { method: "GET", path: /^(.+)$/s, roles: ["files"], run: (asked) => this.file(asked) },
    { method: "GET", path: /^state$/, roles: ["agent"], run: () => this.report() },
    { method: "POST", path: /^end$/, roles: ["agent"], run: (asked) => this.moveEnd(asked) },
    { method: "POST", path: /^close$/, roles: ["agent"], run: () => this.close() },
    { method: "POST", path: /^upload$/, roles: ["agent"], run: (asked) => this.beginUpload(asked) },
    { method: "PUT", path: /^upload\/(\w+)\/(\d{1,4})\/(\d{1,3})$/, roles: ["agent"], run: (asked) => this.takePart(asked) },
    { method: "POST", path: /^upload\/(\w+)\/done$/, roles: ["agent"], run: (asked) => this.finishUpload(asked) },
    { method: "GET", path: /^comments$/, roles: ["agent"], run: ({ query }) => this.commentsOf(query.get("screen")).then((comments) => json(200, { comments })) },
    { method: "POST", path: /^comments$/, roles: ["agent"], run: (asked) => this.bringComments(asked) },
    // The user's own words, written on the page on their machine.
    { method: "POST", path: /^comments\/add$/, roles: ["agent"], run: (asked) => this.comment(asked) },
    { method: "POST", path: /^comments\/([\w-]+)\/replies$/, roles: ["agent"], run: (asked) => this.answerComment(asked, { author: "Plumb", via: "agent" }) },
    { method: "POST", path: /^comments\/([\w-]+)\/resolve$/, roles: ["agent"], run: (asked) => this.resolve(asked) },
    { method: "DELETE", path: /^comments\/([\w-]+)$/, roles: ["agent"], run: (asked) => this.remove(asked) },
  ];

  async fetch(request) {
    try {
      const { pathname, searchParams: query } = new URL(request.url);
      const [, role, path] = /^\/(\w+)\/(.*)$/s.exec(pathname) ?? [];
      const route = this.routes.find((one) => one.method === request.method && one.roles.includes(role) && one.path.test(path));
      if (!route) throw notFound();
      return await route.run({ role, request, query, found: route.path.exec(path).slice(1) });
    } catch (error) {
      return answerError(error);
    }
  }

  // ---------- its life ----------

  // An alarm can be late, so whether the preview has ended is read off the clock.
  async life() {
    const meta = (await this.storage.get("meta")) ?? null;
    const live = meta !== null && Date.now() < meta.ends;
    return { meta, live, release: live ? meta.release : null };
  }

  async alarm() {
    const { meta, live } = await this.life();
    if (meta === null) return;
    if (live) return this.storage.setAlarm(meta.ends);
    if (Date.now() >= meta.ends + HOSTED.keepMs) return this.storage.deleteAll();
    const upload = await this.storage.get("upload");
    const stale = [...((await this.storage.get("stale")) ?? []), ...[meta.release, upload].filter(Boolean)];
    await this.storage.put({ meta: { ...meta, release: null }, stale });
    await this.storage.delete("upload");
    await this.clean();
    await this.storage.setAlarm(meta.ends + HOSTED.keepMs);
  }

  async moveEnd({ request }) {
    const { ends } = await readJson(request);
    // An hour more, as the clock of the user's machine may be ahead.
    if (!Number.isInteger(ends) || ends <= Date.now() || ends > Date.now() + HOSTED.days * DAY_MS + 3600e3) throw invalid("the end is out of range");
    const { meta } = await this.life();
    await this.storage.put("meta", { run: randomText(), release: null, ...meta, ends });
    await this.storage.setAlarm(ends);
    return json(200, { ends });
  }

  // Ends the preview now, so that no comment comes in between the last fetch and the deletion of the Worker.
  async close() {
    const { meta, live } = await this.life();
    if (live) {
      await this.storage.put("meta", { ...meta, ends: Date.now() });
      await this.storage.setAlarm(Date.now());
    }
    return reply(204);
  }

  async report() {
    const { meta, live, release } = await this.life();
    const commented = [...new Set([...(await this.storage.list({ prefix: "comment/" })).keys()].map((key) => key.split("/")[1]))];
    return json(200, { phase: meta === null ? "empty" : live ? "live" : "ended", ends: meta?.ends ?? null, release: release?.number ?? 0, screens: screensOf(release), commented });
  }

  async deleteKeys(keys) {
    for (let at = 0; at < keys.length; at += KEYS_PER_CALL) await this.storage.delete(keys.slice(at, at + KEYS_PER_CALL));
  }

  // Noted before it is deleted, so that what an interruption leaves is found the next time.
  async clean() {
    for (const old of (await this.storage.get("stale")) ?? []) await this.deleteKeys([...partKeys("part", old), ...partKeys("got", old)]);
    await this.storage.delete("stale");
  }

  // ---------- a release ----------

  async beginUpload({ request }) {
    const { number, files } = await readJson(request);
    if (!Number.isInteger(number) || number < 1) throw invalid("a release needs its number");
    const upload = { id: randomText(6), number, files: checkFiles(files) };
    if (!(await this.life()).live) throw new HttpError(409, "ended");
    const before = await this.storage.get("upload");
    const stale = [...((await this.storage.get("stale")) ?? []), ...(before ? [before] : [])];
    await this.storage.put({ upload, stale });
    await this.clean();
    return json(201, { upload: upload.id });
  }

  async pending(id) {
    const upload = await this.storage.get("upload");
    if (upload?.id !== id) throw notFound();
    return upload;
  }

  async takePart({ request, found: [id, index, part] }) {
    const content = await request.arrayBuffer();
    const file = (await this.pending(id)).files[Number(index)];
    if (!file || Number(part) >= partCount(file)) throw notFound();
    if (content.byteLength !== Math.min(HOSTED.part, file.size - Number(part) * HOSTED.part)) throw invalid("a part has the wrong size");
    const place = `${id}/${Number(index)}/${Number(part)}`;
    await this.storage.put({ [`part/${place}`]: content, [`got/${place}`]: true });
    return reply(204);
  }

  async finishUpload({ found: [id] }) {
    const upload = await this.pending(id);
    const { meta, live } = await this.life();
    if (!live) throw new HttpError(409, "ended");
    const parts = partKeys("got", upload);
    if ((await this.storage.list({ prefix: `got/${id}/` })).size !== parts.length) throw new HttpError(409, "incomplete");
    await this.storage.put({ meta: { ...meta, release: upload }, stale: meta.release ? [meta.release] : [] });
    await this.storage.delete("upload");
    await this.deleteKeys(parts);
    await this.clean();
    return json(200, { release: upload.number });
  }

  async file({ found: [address] }) {
    const { release } = await this.life();
    let path;
    try {
      path = decodeURIComponent(address);
    } catch {
      throw notFound();
    }
    const files = release?.files ?? [];
    let index = files.findIndex((file) => file.path === path);
    // Windows and macOS find a file whatever its capitals, so a design made there can rely on it.
    if (index === -1) index = files.findIndex((file) => file.path.toLowerCase() === path.toLowerCase());
    if (index === -1) throw notFound();
    const type = typeOf(files[index].path);
    const headers = { ...RAW_HEADERS, "Content-Type": type };
    const content = this.content(release.id, index, partCount(files[index]));
    if (type !== HTML) return reply(200, content, headers);
    if (files[index].size > PAGE_LIMIT) throw new HttpError(413, "too-large");
    return reply(200, injectPointer(await new Response(content).text()), headers);
  }

  content(id, index, count) {
    let part = 0;
    return new ReadableStream({
      pull: async (controller) => {
        if (part === count) return controller.close();
        const value = await this.storage.get(`part/${id}/${index}/${part}`);
        // The next release took its place meanwhile: broken off, so that half a file is not taken for a whole one.
        if (value === undefined) return controller.error(new Error("the release was replaced"));
        part += 1;
        controller.enqueue(new Uint8Array(value));
      },
    });
  }

  // ---------- comments ----------

  async commentsOf(screen) {
    if (screenName(`${screen}.html`) !== screen) return [];
    const found = await this.storage.list({ prefix: `comment/${screen}/` });
    return [...found.values()].sort((a, b) => a.at.localeCompare(b.at));
  }

  async state({ role, query }) {
    const { meta, live, release } = await this.life();
    if (!live) return json(200, { role, ended: true });
    const screens = screensOf(release);
    const screen = query.get("screen");
    const number = release?.number ?? 0;
    const state = { role, page: pageStamp({ role, hosted: true }), run: meta.run, revision: number, screens, comments: screens.includes(screen) ? await this.commentsOf(screen) : [] };
    return json(200, role === "owner" ? { ...state, release: number } : state);
  }

  // Stored, as an object that is idle for some seconds loses its memory.
  async countReviewerPost() {
    const time = Date.now();
    const posts = ((await this.storage.get("posts")) ?? []).filter((at) => time - at < REVIEWER_WINDOW_MS);
    if (posts.length >= REVIEWER_POSTS) throw new HttpError(429, "too-fast");
    await this.storage.put("posts", [...posts, time]);
  }

  async comment({ role, request }) {
    const { screen, author, text, pin, moment, seen } = await readJson(request);
    const { release } = await this.life();
    if (!release) throw notFound();
    if (role === "reviewer") await this.countReviewerPost();
    if (typeof screen !== "string") throw invalid("a comment needs its screen");
    if (!screensOf(release).includes(screen)) throw notFound();
    const looked = role === "agent" ? seen : { kind: "release", number: release.number };
    const made = makeComment(await this.commentsOf(screen), { author, via: role === "reviewer" ? "reviewer" : "owner", text, pin, moment, seen: looked });
    await this.storage.put(`comment/${screen}/${made.id}`, made);
    return json(201, made);
  }

  async keyOf(id) {
    const keys = [...(await this.storage.list({ prefix: "comment/" })).keys()];
    return keys.find((key) => key.endsWith(`/${id}`)) ?? null;
  }

  // Someone with the host's link may do this only while the preview is live, the agent until the comments are deleted.
  async change(role, id, edit) {
    if (role !== "agent" && !(await this.life()).live) throw notFound();
    const key = await this.keyOf(id);
    if (key === null) throw notFound();
    const comment = await this.storage.get(key);
    edit(comment);
    await this.storage.put(key, comment);
    return comment;
  }

  async answerComment({ role, request, found: [id] }, by) {
    const { author, text, via } = await readJson(request);
    const words = role === "agent" && via !== "owner" ? { ...by, text } : { author, via: "owner", text };
    return json(201, await this.change(role, id, (comment) => pushReply(comment, words)));
  }

  async resolve({ role, request, found: [id] }) {
    const { resolved } = await readJson(request);
    return json(200, await this.change(role, id, (comment) => markResolved(comment, resolved)));
  }

  async remove({ role, found: [id] }) {
    if (role !== "agent" && !(await this.life()).live) throw notFound();
    const key = await this.keyOf(id);
    if (key === null) throw notFound();
    await this.storage.delete(key);
    return reply(204);
  }

  // What is here already is the newer state, so only comments it does not know are taken.
  async bringComments({ request }) {
    const { screen, comments } = await readJson(request);
    const valid = screenName(`${screen}.html`) === screen && parseScreen(JSON.stringify({ format: 1, comments }));
    if (!valid || !valid.every(({ id }) => /^[\w-]{1,40}$/.test(id))) throw invalid("not a screen's comments");
    if ((await this.life()).meta === null) throw notFound();
    const known = new Set((await this.commentsOf(screen)).map(({ id }) => id));
    const added = valid.filter(({ id }) => !known.has(id));
    if (known.size + added.length > LIMITS.comments) throw new HttpError(409, "full");
    for (let at = 0; at < added.length; at += KEYS_PER_CALL) {
      await this.storage.put(Object.fromEntries(added.slice(at, at + KEYS_PER_CALL).map((one) => [`comment/${screen}/${one.id}`, one])));
    }
    return json(200, { added: added.length });
  }
}
