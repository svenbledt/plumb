#!/usr/bin/env node
// Screenshots of a page at given window sizes, taken with a Chromium browser already on the machine.
// Usage: node screenshot.mjs <file or URL> <output folder> [<width>x<height> ...]
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_SIZES = [[1280, 1600], [390, 1600]];
const MAX_SIDE = 8000;
const MAX_SIZES = 8;
const TIMEOUT_MS = 30000;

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

export function findBrowser(candidates = browserCandidates()) {
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile()) ?? null;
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

export function browserArguments(url, outputPath, [width, height], profileDir) {
  return [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--virtual-time-budget=5000", `--user-data-dir=${profileDir}`,
    `--window-size=${width},${height}`, `--screenshot=${outputPath}`, url,
  ];
}

export function takeScreenshots(browser, url, outputDir, sizes) {
  mkdirSync(outputDir, { recursive: true });
  const profileDir = mkdtempSync(join(tmpdir(), "plumb-browser-"));
  const written = [];
  try {
    for (const size of sizes) {
      const outputPath = join(resolve(outputDir), `screen-${size[0]}x${size[1]}.png`);
      rmSync(outputPath, { force: true });
      spawnSync(browser, browserArguments(url, outputPath, size, profileDir), { timeout: TIMEOUT_MS, stdio: "ignore" });
      if (existsSync(outputPath) && statSync(outputPath).size > 0) written.push(outputPath);
    }
  } finally {
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  return written;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [target, outputDir, ...sizeTexts] = process.argv.slice(2);
  const sizes = sizeTexts.length === 0 ? DEFAULT_SIZES : sizeTexts.map(parseSize);
  const url = target ? targetUrl(target) : null;
  if (!target || !outputDir || url === null || sizes.includes(null) || sizes.length > MAX_SIZES) {
    process.stderr.write(
      "Usage: node screenshot.mjs <file or URL> <output folder> [<width>x<height> ...]\n" +
        `The file must exist; sizes are whole numbers from 100 to ${MAX_SIDE}, at most ${MAX_SIZES} of them.\n`,
    );
    process.exit(1);
  }
  const browser = findBrowser();
  if (browser === null) {
    process.stderr.write("No Chrome, Edge or Chromium found. Set PLUMB_BROWSER to a browser's path, or use another way to see the page.\n");
    process.exit(2);
  }
  const written = takeScreenshots(browser, url, outputDir, sizes);
  process.stdout.write(written.map((path) => `${path}\n`).join(""));
  if (written.length < sizes.length) {
    process.stderr.write(`${sizes.length - written.length} of ${sizes.length} screenshots were not written.\n`);
    process.exit(3);
  }
}
