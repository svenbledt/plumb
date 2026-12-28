#!/usr/bin/env node
// Reports which of the programs Plumb uses are on this machine, one line each, for the setup skill to read.
// Usage: node doctor.mjs
import { spawnSync } from "node:child_process";
import { isAbsolute } from "node:path";

import { isMain } from "./is-main.mjs";
import { onPath } from "./on-path.mjs";
import { findCf, NODE_NEEDED, nodeIsEnough } from "./preview-cloud.mjs";
import { configWarning, findTunnel, tunnelConfig } from "./preview-tunnel.mjs";
import { findBrowser } from "./screenshot.mjs";
import { findMediaTools } from "./scroll-media.mjs";

const MIN_NODE_MAJOR = 20;
const TIMEOUT_MS = 8000;
// The first cloudflared that takes --allowed-mail.
const MAIL_VERSION = [2026, 9, 2];

// The first line a command prints, or null when it is absent, fails or hangs.
export function firstLine(command, args) {
  // Never a bare or relative name, which would be looked for in the working folder.
  const program = isAbsolute(command) ? command : /[\\/]/.test(command) ? null : onPath(command);
  if (program === null) return null;
  try {
    const result = spawnSync(program, args, { encoding: "utf8", timeout: TIMEOUT_MS, windowsHide: true });
    if (result.error || result.status !== 0) return null;
    return `${result.stdout}${result.stderr}`.split(/\r?\n/).find((line) => line.trim() !== "")?.trim() ?? "";
  } catch {
    return null;
  }
}

export function nodeCheck(version = process.versions.node) {
  const major = Number(version.split(".")[0]);
  return major >= MIN_NODE_MAJOR
    ? { name: "node", ok: true, detail: `Node ${version}` }
    : { name: "node", ok: false, detail: `Node ${version} is older than ${MIN_NODE_MAJOR}; the hooks and tools need ${MIN_NODE_MAJOR} or newer` };
}

export function browserCheck(browser = findBrowser()) {
  return browser
    ? { name: "browser", ok: true, detail: browser }
    : { name: "browser", ok: false, detail: "no Chrome, Edge or Chromium found; Plumb cannot take its own screenshots" };
}

// Asks about the active github.com account only: a stale second account or host must not read as signed out.
// Older gh releases lack --active, so a refusal falls back to the status of every github.com account.
export function githubSignedIn(run = firstLine) {
  const host = ["auth", "status", "--hostname", "github.com"];
  return run("gh", [...host, "--active"]) !== null || run("gh", host) !== null;
}

export function githubCheck(version = firstLine("gh", ["--version"]), signedIn = version !== null && githubSignedIn()) {
  if (version === null) return { name: "gh", ok: false, detail: "GitHub CLI not found; Plumb can still give an issue link to open by hand" };
  return signedIn
    ? { name: "gh", ok: true, detail: `${version}, signed in` }
    : { name: "gh", ok: false, detail: `${version}, not signed in; run gh auth login to let Plumb post an issue for you` };
}

const readVersion = (program) => (program === null ? null : firstLine(program, ["--version"]));

export function tunnelCheck(found = findTunnel(), version = readVersion(found), config = tunnelConfig()) {
  if (!found) return { name: "tunnel", ok: false, detail: "cloudflared not found; needed only to share a design with people elsewhere" };
  const number = /\bversion (\d+)\.(\d+)\.(\d+)/.exec(version ?? "")?.slice(1).map(Number);
  const differs = number?.findIndex((part, index) => part !== MAIL_VERSION[index]) ?? -1;
  const old = differs !== -1 && number[differs] < MAIL_VERSION[differs];
  const notes = [
    `${found}, version ${number?.join(".") ?? "unknown"}`,
    old && `too old to limit a share to named people (needs ${MAIL_VERSION.join(".")} or newer)`,
    config && configWarning(config),
  ];
  return { name: "tunnel", ok: true, detail: notes.filter(Boolean).join("; ") };
}

export function hostingCheck(cf = findCf(), enough = nodeIsEnough()) {
  if (!cf) return { name: "hosting", ok: false, detail: "Cloudflare's program cf not found; needed only to host a design on the user's own Cloudflare account" };
  const detail = `${cf.entry}, version ${cf.version}`;
  return enough ? { name: "hosting", ok: true, detail } : { name: "hosting", ok: false, detail: `${detail}; it needs Node ${NODE_NEEDED.join(".")} or newer` };
}

export function mediaCheck(tools = findMediaTools(), version = tools.ffmpeg ? firstLine(tools.ffmpeg, ["-version"]) : null) {
  if (!tools.ffmpeg && !tools.ffprobe) {
    return { name: "media", ok: false, detail: "ffmpeg and ffprobe not found; needed only for 3D scrolling worlds" };
  }
  if (!tools.ffmpeg || !tools.ffprobe) {
    const missing = tools.ffmpeg ? "ffprobe" : "ffmpeg";
    return { name: "media", ok: false, detail: `${missing} not found; both ffmpeg and ffprobe are needed for 3D scrolling worlds` };
  }
  const parsed = /\bversion ([^\s]+)/.exec(version ?? "")?.[1] ?? "unknown";
  return { name: "media", ok: true, detail: `${tools.ffmpeg}, version ${parsed}` };
}

export function report(checks) {
  return checks.map((check) => `${check.ok ? "ok     " : "missing"} ${check.name}: ${check.detail}`).join("\n");
}

if (isMain(import.meta.url)) {
  process.stdout.write(`${report([nodeCheck(), browserCheck(), githubCheck(), tunnelCheck(), hostingCheck(), mediaCheck()])}\n`);
}
