#!/usr/bin/env node
// Screenshots of a page at given window sizes, taken with a Chromium browser already on the machine.
// Usage: node screenshot.mjs <file or URL> <output folder> [--name <stem>] [<width>x<height> ...]
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { deflateSync, inflateSync } from "node:zlib";

import { isMain } from "./is-main.mjs";
import { onPath } from "./on-path.mjs";

const DEFAULT_SIZES = [[1280, 1600], [390, 1600]];
const MAX_SIDE = 8000;
const MAX_SIZES = 8;
const TIMEOUT_MS = 45000;
const READY_MS = 30000;
const START_MS = 15000;
const CLOSE_MS = 3000;
const STILL_TRIES = 12;
const PAGE_BUDGET_MS = 5000;
// A framed page starts loading after its frame, so an app that fetches data needs longer to leave its loading state.
const FRAMED_BUDGET_MS = 15000;
// A headless Chromium window is never laid out narrower than this, so a narrower page is framed and cropped.
export const MIN_WINDOW_WIDTH = 500;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// Where Chrome, Edge and Chromium install themselves, per platform, most likely first.
export function browserCandidates(platform = process.platform, env = process.env) {
  const candidates = [];
  if (env.PLUMB_BROWSER) candidates.push(env.PLUMB_BROWSER);
  if (platform === "win32") {
    const roots = [env["ProgramFiles"], env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter(Boolean);
    for (const root of roots) {
      candidates.push(join(root, "Google", "Chrome", "Application", "chrome.exe"));
      candidates.push(join(root, "Microsoft", "Edge", "Application", "msedge.exe"));
      candidates.push(join(root, "Chromium", "Application", "chrome.exe"));
    }
  } else if (platform === "darwin") {
    for (const name of ["Google Chrome", "Microsoft Edge", "Chromium"]) {
      candidates.push(`/Applications/${name}.app/Contents/MacOS/${name}`);
    }
  } else {
    for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"]) {
      candidates.push(`/usr/bin/${name}`, `/usr/local/bin/${name}`, `/snap/bin/${name}`);
    }
  }
  return candidates;
}

// A bare name, as PLUMB_BROWSER may hold, is looked for in PATH; a relative path would start from the working folder.
export function findBrowser(candidates = browserCandidates()) {
  for (const candidate of candidates) {
    if (isAbsolute(candidate)) {
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    } else if (!/[\\/]/.test(candidate)) {
      const found = onPath(candidate);
      if (found) return found;
    }
  }
  return null;
}

// "1280x1600" as [1280, 1600]; null when it is not two whole numbers within the limits.
export function parseSize(text) {
  const match = /^(\d{2,4})x(\d{2,4})$/.exec(String(text));
  if (!match) return null;
  const size = [Number(match[1]), Number(match[2])];
  return size.every((side) => side >= 100 && side <= MAX_SIDE) ? size : null;
}

// A web address is passed through; anything else must be an existing file and becomes a file address.
export function targetUrl(target) {
  if (/^https?:\/\//i.test(target)) return new URL(target).href;
  const path = resolve(target);
  return existsSync(path) && statSync(path).isFile() ? pathToFileURL(path).href : null;
}

export function browserArguments(url, outputPath, [width, height], profileDir, budgetMs = PAGE_BUDGET_MS) {
  return [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", `--virtual-time-budget=${budgetMs}`, `--user-data-dir=${profileDir}`,
    `--window-size=${width},${height}`, `--screenshot=${outputPath}`, url,
  ];
}

// A page that shows the address in a frame of the asked width, so its layout and media queries see that width.
export function framePage(url, [width, height]) {
  const address = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;overflow:hidden;background:#fff}` +
    `iframe{display:block;border:0;width:${width}px;height:${height}px}</style><iframe src="${address}"></iframe>`;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(data.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), body.length + 4);
  return chunk;
}

// The left `width` pixels of an 8-bit, non-interlaced RGB or RGBA PNG; null for any other PNG or a damaged one.
export function cropPngWidth(png, width) {
  if (png.length < 33 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  const fullWidth = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const channels = { 2: 3, 6: 4 }[png[25]];
  if (png[24] !== 8 || !channels || png[28] !== 0 || width < 1 || width > fullWidth) return null;
  const parts = [];
  for (let at = 8; at + 12 <= png.length; ) {
    const length = png.readUInt32BE(at);
    if (at + 12 + length > png.length) return null;
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  let raw;
  try {
    raw = inflateSync(Buffer.concat(parts));
  } catch {
    return null;
  }
  const stride = fullWidth * channels;
  if (raw.length !== (stride + 1) * height) return null;
  const out = Buffer.alloc((width * channels + 1) * height);
  let previous = Buffer.alloc(stride);
  for (let row = 0; row < height; row += 1) {
    const filter = raw[row * (stride + 1)];
    const line = Buffer.from(raw.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1)));
    for (let i = 0; i < stride; i += 1) {
      const left = i >= channels ? line[i - channels] : 0;
      const up = previous[i];
      const upLeft = i >= channels ? previous[i - channels] : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const [dl, du, dul] = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - upLeft)];
        predicted = dl <= du && dl <= dul ? left : du <= dul ? up : upLeft;
      } else if (filter !== 0) return null;
      line[i] = (line[i] + predicted) & 0xff;
    }
    line.copy(out, row * (width * channels + 1) + 1, 0, width * channels);
    previous = line;
  }
  const header = Buffer.from(png.subarray(16, 29));
  header.writeUInt32BE(width, 0);
  return Buffer.concat([PNG_SIGNATURE, pngChunk("IHDR", header), pngChunk("IDAT", deflateSync(out)), pngChunk("IEND", Buffer.alloc(0))]);
}

// A file name stem from the command line: letters, digits, dot, dash and underscore only, so it cannot leave the folder.
export function parseName(text) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(String(text)) && !String(text).includes("..") ? String(text) : null;
}

// Windows lets go of a browser's profile some time after it exits. One still held after the retries is left to the
// system's temp cleanup, since the screenshots are already taken.
function removeProfile(profileDir) {
  try {
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    process.stderr.write(`plumb: left the browser's temporary profile behind (${error.code}): ${profileDir}\n`);
  }
}

export function takeScreenshots(browser, url, outputDir, sizes, name = "screen") {
  mkdirSync(outputDir, { recursive: true });
  const profileDir = mkdtempSync(join(tmpdir(), "plumb-browser-"));
  const written = [];
  try {
    for (const size of sizes) {
      const outputPath = join(resolve(outputDir), `${name}-${size[0]}x${size[1]}.png`);
      rmSync(outputPath, { force: true });
      const narrow = size[0] < MIN_WINDOW_WIDTH;
      let address = url;
      if (narrow) {
        const frameFile = join(profileDir, `frame-${size[0]}x${size[1]}.html`);
        writeFileSync(frameFile, framePage(url, size));
        address = pathToFileURL(frameFile).href;
      }
      const windowSize = [Math.max(size[0], MIN_WINDOW_WIDTH), size[1]];
      spawnSync(browser, browserArguments(address, outputPath, windowSize, profileDir, narrow ? FRAMED_BUDGET_MS : PAGE_BUDGET_MS), { timeout: TIMEOUT_MS, stdio: "ignore" });
      if (!existsSync(outputPath) || statSync(outputPath).size === 0) continue;
      if (narrow) {
        const cropped = cropPngWidth(readFileSync(outputPath), size[0]);
        if (cropped === null) {
          rmSync(outputPath, { force: true });
          continue;
        }
        writeFileSync(outputPath, cropped);
      }
      written.push(outputPath);
    }
  } finally {
    removeProfile(profileDir);
  }
  return written;
}

// Waits for a browser that was asked to close, and ends one that does not, or it would keep the command from ending.
export async function endBrowser(child, ended, graceMs = CLOSE_MS) {
  const isOver = async () => {
    const wait = new AbortController();
    try {
      return await Promise.race([ended.then(() => true), sleep(graceMs, false, { signal: wait.signal })]);
    } finally {
      wait.abort();
    }
  };
  if (await isOver()) return;
  child.kill("SIGKILL");
  await isOver();
  child.stdio.forEach((pipe) => pipe?.destroy());
  child.unref();
}

// A picture of a page that says itself when it is ready: `ready` is an expression that has a value in it by then. The
// browser is driven over a pipe, because one that is only given an address goes by a clock that runs ahead of slow pages.
// Returns that value when there is a picture, else false, and leaves none that was taken too early.
export async function photograph(browser, url, outputPath, [width, height], ready, waitMs = READY_MS) {
  // One of an earlier run must not pass for this one's.
  rmSync(outputPath, { force: true });
  const profileDir = mkdtempSync(join(tmpdir(), "plumb-browser-"));
  const child = spawn(browser, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--remote-debugging-pipe", `--user-data-dir=${profileDir}`, "about:blank",
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const ended = new Promise((done) => child.once("close", done).once("error", done));
  const limit = setTimeout(() => child.kill("SIGKILL"), waitMs + START_MS);
  const waiting = new Map();
  let rest = "";
  let count = 0;
  child.stdio[3].on("error", () => {});
  child.stdio[4].on("error", () => {}).setEncoding("utf8").on("data", (chunk) => {
    const parts = (rest + chunk).split("\0");
    rest = parts.pop();
    for (const { id, result } of parts.map((part) => JSON.parse(part))) waiting.get(id)?.(result ?? null);
  });
  // Null when the browser refuses the command or is gone.
  const send = (method, params = {}, sessionId) => new Promise((done) => {
    count += 1;
    waiting.set(count, done);
    ended.then(() => done(null));
    child.stdio[3].write(`${JSON.stringify({ id: count, method, params, sessionId })}\0`);
  });
  try {
    const target = await send("Target.createTarget", { url: "about:blank" });
    const session = target && (await send("Target.attachToTarget", { targetId: target.targetId, flatten: true }));
    if (!session) return false;
    const call = (method, params) => send(method, params, session.sessionId);
    await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await call("Page.navigate", { url });
    const isReady = async () => (await call("Runtime.evaluate", { expression: ready, returnByValue: true }))?.result?.value || false;
    for (const end = Date.now() + waitMs; !(await isReady()); await sleep(100)) if (Date.now() > end || child.exitCode !== null) return false;
    // What a design still draws comes in now. One that never stands still is taken as it is after a while.
    let picture = null;
    for (let tries = 0, before; tries < STILL_TRIES && (picture === null || picture !== before); tries += 1) {
      await sleep(250);
      before = picture;
      picture = (await call("Page.captureScreenshot", { format: "png" }))?.data ?? null;
    }
    const said = await isReady();
    if (picture === null || !said) return false;
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, Buffer.from(picture, "base64"));
    return said;
  } finally {
    send("Browser.close");
    await endBrowser(child, ended);
    clearTimeout(limit);
    removeProfile(profileDir);
  }
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const nameAt = args.indexOf("--name");
  const name = nameAt === -1 ? "screen" : parseName(args[nameAt + 1] ?? "");
  if (nameAt !== -1) args.splice(nameAt, 2);
  const [target, outputDir, ...sizeTexts] = args;
  const sizes = sizeTexts.length === 0 ? DEFAULT_SIZES : sizeTexts.map(parseSize);
  const url = target ? targetUrl(target) : null;
  if (!target || !outputDir || url === null || name === null || sizes.includes(null) || sizes.length > MAX_SIZES) {
    process.stderr.write(
      "Usage: node screenshot.mjs <file or URL> <output folder> [--name <stem>] [<width>x<height> ...]\n" +
        `The file must exist; sizes are whole numbers from 100 to ${MAX_SIDE}, at most ${MAX_SIZES} of them.\n`,
    );
    process.exit(1);
  }
  const browser = findBrowser();
  if (browser === null) {
    process.stderr.write("No Chrome, Edge or Chromium found. Set PLUMB_BROWSER to a browser's path, or use another way to see the page.\n");
    process.exit(2);
  }
  const written = takeScreenshots(browser, url, outputDir, sizes, name);
  process.stdout.write(written.map((path) => `${path}\n`).join(""));
  if (written.length < sizes.length) {
    process.stderr.write(`${sizes.length - written.length} of ${sizes.length} screenshots were not written.\n`);
    process.exit(3);
  }
}
