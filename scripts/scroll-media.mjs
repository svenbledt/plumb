#!/usr/bin/env node
// Processes 3D scrolling-world clips through ffmpeg and ffprobe without exposing shell or bare-name lookups.
import { spawnSync } from "node:child_process";
import { accessSync, constants, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, isAbsolute, join } from "node:path";

import { isMain } from "./is-main.mjs";
import { onPath } from "./on-path.mjs";

const PROBE_TIMEOUT_MS = 15_000;
const ENCODE_TIMEOUT_MS = 180_000;
const DEFAULT_SSIM_THRESHOLD = 0.95;
const PROTOCOL_PREFIX = /^[a-zA-Z][a-zA-Z0-9+.-]*:(?![\\/])/;
const DRIVE_ONLY = /^[a-zA-Z]:[\\/]/;

export class MediaError extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

function validOverride(file) {
  if (!file || !isAbsolute(file)) return null;
  try {
    if (!statSync(file).isFile()) return null;
    if (extname(file).toLowerCase() !== ".mjs") accessSync(file, constants.X_OK);
    return file;
  } catch {
    return null;
  }
}

export function findMediaTools(env = process.env, project = process.cwd()) {
  const ffmpeg = validOverride(env.PLUMB_FFMPEG) ?? onPath("ffmpeg", env, project);
  const ffprobe = validOverride(env.PLUMB_FFPROBE) ?? onPath("ffprobe", env, project);
  return { ffmpeg, ffprobe };
}

function assertSafePath(value, label) {
  if (!value || typeof value !== "string" || value.startsWith("-")) {
    throw new MediaError(`invalid ${label} path`);
  }
  // Reject ffmpeg protocol prefixes (http:, pipe:, file:) while allowing Windows drive paths.
  if (PROTOCOL_PREFIX.test(value) || (/^[a-zA-Z][a-zA-Z0-9+.-]+:/.test(value) && !DRIVE_ONLY.test(value))) {
    throw new MediaError(`invalid ${label} path: protocol prefixes are not allowed`);
  }
}

function assertExtension(file, allowed, label) {
  const ext = extname(file).toLowerCase();
  if (!allowed.includes(ext)) {
    throw new MediaError(`${label} extension must be one of ${allowed.join(", ")}`);
  }
}

function requireFile(file, label) {
  assertSafePath(file, label);
  try {
    if (!statSync(file).isFile()) throw new MediaError(`${label} must be a file: ${file}`);
  } catch (error) {
    if (error instanceof MediaError) throw error;
    throw new MediaError(`${label} not found: ${file}`);
  }
}

function runTool(program, name, args, timeout, env = process.env) {
  if (!program) throw new MediaError(`${name} not found; install ffmpeg to process 3D scrolling-world clips`, 2);
  // Test fixtures are .mjs files, which Windows cannot start directly without node.
  const isNodeFixture = extname(program).toLowerCase() === ".mjs";
  const bin = isNodeFixture ? process.execPath : program;
  const fullArgs = isNodeFixture ? [program, ...args] : args;
  const result = spawnSync(bin, fullArgs, { encoding: "utf8", timeout, env, windowsHide: true });
  if (result.error) throw new MediaError(`${name} failed: ${result.error.message}`);
  if (result.status !== 0) {
    const lines = `${result.stderr}\n${result.stdout}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const line = lines.at(-1) ?? `exit ${result.status}`;
    throw new MediaError(`${name} failed: ${line}`);
  }
  return result;
}

function parseFps(rate) {
  if (!rate || typeof rate !== "string") return null;
  const [num, den = "1"] = rate.split("/");
  const n = Number(num);
  const d = Number(den);
  return Number.isFinite(n) && Number.isFinite(d) && d > 0 ? Math.round((n / d) * 1000) / 1000 : null;
}

function maxKeyframeInterval(packets) {
  if (!Array.isArray(packets) || packets.length === 0) return null;
  let lastKey = -1;
  let maxGap = 0;
  for (let i = 0; i < packets.length; i += 1) {
    if (String(packets[i]?.flags ?? "").includes("K")) {
      if (lastKey !== -1) maxGap = Math.max(maxGap, i - lastKey);
      lastKey = i;
    }
  }
  return maxGap > 0 ? maxGap : (lastKey === 0 ? 1 : null);
}

export function probe(videoPath, opts = {}) {
  const tools = opts.tools ?? findMediaTools(opts.env);
  if (!tools.ffprobe) throw new MediaError("ffprobe not found; install ffmpeg to inspect scrolling-world clips", 2);
  requireFile(videoPath, "video");
  const args = [
    "-v", "error", "-print_format", "json",
    "-select_streams", "v:0", "-show_streams", "-show_format", "-show_packets",
    "-show_entries", "packet=flags", videoPath,
  ];
  const { stdout } = runTool(tools.ffprobe, "ffprobe", args, PROBE_TIMEOUT_MS, opts.env);
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new MediaError("could not parse ffprobe output");
  }
  const stream = parsed.streams?.find((s) => s.codec_type === "video");
  if (!stream) throw new MediaError("no video stream found");
  const duration = Number(parsed.format?.duration ?? stream.duration);
  const width = Number(stream.width);
  const height = Number(stream.height);
  return {
    width: Number.isFinite(width) ? width : null,
    height: Number.isFinite(height) ? height : null,
    fps: parseFps(stream.r_frame_rate),
    duration: Number.isFinite(duration) ? Math.round(duration * 1000) / 1000 : null,
    codec: stream.codec_name ?? "unknown",
    keyframeInterval: maxKeyframeInterval(parsed.packets),
  };
}

export function extractFrame(videoPath, opts) {
  const { at, out } = opts ?? {};
  if (at !== "first" && at !== "last") throw new MediaError("--at must be first or last");
  assertSafePath(out, "output");
  assertExtension(out, [".png"], "frame output");
  const tools = opts.tools ?? findMediaTools(opts.env);
  if (!tools.ffmpeg) throw new MediaError("ffmpeg not found; install ffmpeg to extract boundary frames", 2);
  requireFile(videoPath, "video");
  // Without -frames:v 1, -update 1 overwrites out until EOF so the true last frame is written.
  const args = at === "last"
    ? ["-hide_banner", "-loglevel", "error", "-y", "-sseof", "-3", "-i", videoPath, "-update", "1", out]
    : ["-hide_banner", "-loglevel", "error", "-y", "-i", videoPath, "-frames:v", "1", out];
  runTool(tools.ffmpeg, "ffmpeg", args, PROBE_TIMEOUT_MS, opts.env);
  return { out };
}

export function verifySeam(clipA, clipB, opts = {}) {
  const threshold = opts.threshold ?? DEFAULT_SSIM_THRESHOLD;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    throw new MediaError("--threshold must be between 0 and 1");
  }
  if (opts.outDir !== undefined) assertSafePath(opts.outDir, "out-dir");
  const tools = opts.tools ?? findMediaTools(opts.env);
  if (!tools.ffmpeg) throw new MediaError("ffmpeg not found; install ffmpeg to verify seams", 2);
  requireFile(clipA, "clipA");
  requireFile(clipB, "clipB");

  const keepDir = Boolean(opts.outDir);
  const workDir = opts.outDir ?? mkdtempSync(join(tmpdir(), "plumb-seam-"));
  if (keepDir) mkdirSync(workDir, { recursive: true });
  const frameA = join(workDir, "seam-a-last.png");
  const frameB = join(workDir, "seam-b-first.png");
  let pass = false;
  try {
    extractFrame(clipA, { at: "last", out: frameA, tools, env: opts.env });
    extractFrame(clipB, { at: "first", out: frameB, tools, env: opts.env });
    const args = ["-hide_banner", "-i", frameA, "-i", frameB, "-filter_complex", "ssim", "-f", "null", "-"];
    const { stderr, stdout } = runTool(tools.ffmpeg, "ffmpeg", args, PROBE_TIMEOUT_MS, opts.env);
    const match = /\bAll:([0-9]+(?:\.[0-9]+)?)/.exec(`${stderr}\n${stdout}`);
    if (!match) throw new MediaError("could not read SSIM score from ffmpeg output");
    const ssim = Math.round(Number(match[1]) * 10000) / 10000;
    pass = ssim >= threshold;
    return keepDir || !pass
      ? { ssim, pass, threshold, frameA, frameB }
      : { ssim, pass, threshold };
  } finally {
    if (!keepDir && pass) rmSync(workDir, { recursive: true, force: true });
  }
}

export function encodeClip(videoPath, opts) {
  const { out, width, gop = 1 } = opts ?? {};
  assertSafePath(out, "output");
  assertExtension(out, [".mp4", ".webm"], "encode output");
  if (width !== undefined && (!Number.isInteger(width) || width <= 0)) {
    throw new MediaError("--width must be a positive integer");
  }
  if (!Number.isInteger(gop) || gop <= 0) throw new MediaError("--gop must be a positive integer");
  const tools = opts.tools ?? findMediaTools(opts.env);
  if (!tools.ffmpeg) throw new MediaError("ffmpeg not found; install ffmpeg to encode clips", 2);
  requireFile(videoPath, "video");

  const isWebm = extname(out).toLowerCase() === ".webm";
  // Round widths to even dimensions so yuv420p never fails on odd-sized inputs or flags.
  const evenWidth = width !== undefined ? Math.max(2, width - (width % 2)) : undefined;
  const scale = evenWidth !== undefined ? `scale=${evenWidth}:-2` : "scale=trunc(iw/2)*2:trunc(ih/2)*2";
  const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", videoPath, "-an", "-vf", scale];
  if (isWebm) {
    args.push("-c:v", "libvpx-vp9", "-crf", "30", "-b:v", "0", "-g", String(gop), "-pix_fmt", "yuv420p", out);
  } else {
    // Dense keyframes and faststart keep bidirectional scroll scrubbing responsive in browsers.
    args.push("-c:v", "libx264", "-crf", "22", "-preset", "medium", "-g", String(gop), "-keyint_min", String(gop), "-pix_fmt", "yuv420p", "-movflags", "+faststart", out);
  }
  runTool(tools.ffmpeg, "ffmpeg", args, ENCODE_TIMEOUT_MS, opts.env);
  return { out };
}

export function extractPoster(videoPath, opts) {
  const { out } = opts ?? {};
  assertSafePath(out, "output");
  assertExtension(out, [".webp", ".jpg", ".jpeg"], "poster output");
  const tools = opts.tools ?? findMediaTools(opts.env);
  if (!tools.ffmpeg) throw new MediaError("ffmpeg not found; install ffmpeg to extract poster frames", 2);
  requireFile(videoPath, "video");
  const isWebp = extname(out).toLowerCase() === ".webp";
  const qualityArgs = isWebp ? ["-c:v", "libwebp", "-quality", "80"] : ["-q:v", "4"];
  const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", videoPath, "-frames:v", "1", ...qualityArgs, out];
  runTool(tools.ffmpeg, "ffmpeg", args, PROBE_TIMEOUT_MS, opts.env);
  return { out };
}

function parseFlags(tokens, allowed) {
  const flags = {};
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!allowed.includes(token)) throw new MediaError(`unknown flag: ${token}`);
    const value = tokens[i + 1];
    if (value === undefined) throw new MediaError(`missing value for ${token}`);
    flags[token] = value;
    i += 1;
  }
  return flags;
}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!command) throw new MediaError("usage: scroll-media.mjs <probe|frame|verify-seam|encode|poster> ...");
  if (command === "probe") {
    assertSafePath(rest[0], "video");
    parseFlags(rest.slice(1), []);
    return { command, video: rest[0] };
  }
  if (command === "frame") {
    assertSafePath(rest[0], "video");
    const flags = parseFlags(rest.slice(1), ["--at", "--out"]);
    const at = flags["--at"];
    const out = flags["--out"];
    if (at !== "first" && at !== "last") throw new MediaError("--at must be first or last");
    if (!out) throw new MediaError("--out is required");
    assertSafePath(out, "output");
    assertExtension(out, [".png"], "frame output");
    return { command, video: rest[0], at, out };
  }
  if (command === "verify-seam") {
    assertSafePath(rest[0], "clipA");
    assertSafePath(rest[1], "clipB");
    const flags = parseFlags(rest.slice(2), ["--threshold", "--out-dir"]);
    const rawThreshold = flags["--threshold"];
    if (rawThreshold !== undefined && rawThreshold.trim() === "") {
      throw new MediaError("--threshold must be between 0 and 1");
    }
    const threshold = rawThreshold === undefined ? DEFAULT_SSIM_THRESHOLD : Number(rawThreshold);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
      throw new MediaError("--threshold must be between 0 and 1");
    }
    const outDir = flags["--out-dir"];
    if (outDir !== undefined) assertSafePath(outDir, "out-dir");
    return { command, clipA: rest[0], clipB: rest[1], threshold, outDir };
  }
  if (command === "encode") {
    assertSafePath(rest[0], "video");
    const flags = parseFlags(rest.slice(1), ["--out", "--width", "--gop"]);
    const out = flags["--out"];
    if (!out) throw new MediaError("--out is required");
    assertSafePath(out, "output");
    assertExtension(out, [".mp4", ".webm"], "encode output");
    const rawWidth = flags["--width"];
    if (rawWidth !== undefined && rawWidth.trim() === "") throw new MediaError("--width must be a positive integer");
    const width = rawWidth === undefined ? undefined : Number(rawWidth);
    if (width !== undefined && (!Number.isInteger(width) || width <= 0)) {
      throw new MediaError("--width must be a positive integer");
    }
    const rawGop = flags["--gop"];
    if (rawGop !== undefined && rawGop.trim() === "") throw new MediaError("--gop must be a positive integer");
    const gop = rawGop === undefined ? 1 : Number(rawGop);
    if (!Number.isInteger(gop) || gop <= 0) throw new MediaError("--gop must be a positive integer");
    return { command, video: rest[0], out, width, gop };
  }
  if (command === "poster") {
    assertSafePath(rest[0], "video");
    const flags = parseFlags(rest.slice(1), ["--out"]);
    const out = flags["--out"];
    if (!out) throw new MediaError("--out is required");
    assertSafePath(out, "output");
    assertExtension(out, [".webp", ".jpg", ".jpeg"], "poster output");
    return { command, video: rest[0], out };
  }
  throw new MediaError(`unknown command: ${command}`);
}

export function runMedia(argv, env = process.env) {
  const parsed = parseArgs(argv);
  if (parsed.command === "probe") return { status: 0, output: JSON.stringify(probe(parsed.video, { env })) };
  if (parsed.command === "frame") {
    const res = extractFrame(parsed.video, { at: parsed.at, out: parsed.out, env });
    return { status: 0, output: `frame: ${res.out}` };
  }
  if (parsed.command === "verify-seam") {
    const res = verifySeam(parsed.clipA, parsed.clipB, { threshold: parsed.threshold, outDir: parsed.outDir, env });
    const label = res.pass ? "pass" : "fail";
    const extra = res.frameA ? ` (${res.frameA}, ${res.frameB})` : "";
    return { status: res.pass ? 0 : 1, output: `seam: ${label} ssim=${res.ssim} threshold=${res.threshold}${extra}` };
  }
  if (parsed.command === "encode") {
    const res = encodeClip(parsed.video, { out: parsed.out, width: parsed.width, gop: parsed.gop, env });
    return { status: 0, output: `encoded: ${res.out}` };
  }
  const res = extractPoster(parsed.video, { out: parsed.out, env });
  return { status: 0, output: `poster: ${res.out}` };
}

if (isMain(import.meta.url)) {
  try {
    const result = runMedia(process.argv.slice(2));
    process.stdout.write(`${result.output}\n`);
    process.exit(result.status);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(error instanceof MediaError ? error.code : 1);
  }
}
