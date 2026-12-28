#!/usr/bin/env node
// Processes 3D scrolling-world clips through ffmpeg and ffprobe without exposing shell or bare-name lookups.
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, isAbsolute, join } from "node:path";

import { isMain } from "./is-main.mjs";
import { onPath } from "./on-path.mjs";

const PROBE_TIMEOUT_MS = 15_000;
const ENCODE_TIMEOUT_MS = 180_000;
const DEFAULT_SSIM_THRESHOLD = 0.95;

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
}

function requireFile(file, label) {
  assertSafePath(file, label);
  if (!existsSync(file)) throw new MediaError(`${label} not found: ${file}`);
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
    const line = `${result.stderr}${result.stdout}`.split(/\r?\n/).find((l) => l.trim()) ?? `exit ${result.status}`;
    throw new MediaError(`${name} failed: ${line.trim()}`);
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

export function probe(videoPath, opts = {}) {
  const tools = opts.tools ?? findMediaTools(opts.env);
  if (!tools.ffprobe) throw new MediaError("ffprobe not found; install ffmpeg to inspect scrolling-world clips", 2);
  requireFile(videoPath, "video");
  const args = ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", videoPath];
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
  return {
    width: Number(stream.width),
    height: Number(stream.height),
    fps: parseFps(stream.r_frame_rate),
    duration: Number.isFinite(duration) ? Math.round(duration * 1000) / 1000 : null,
    codec: stream.codec_name ?? "unknown",
  };
}

export function extractFrame(videoPath, opts) {
  const { at, out } = opts ?? {};
  if (at !== "first" && at !== "last") throw new MediaError("--at must be first or last");
  assertSafePath(out, "output");
  const tools = opts.tools ?? findMediaTools(opts.env);
  if (!tools.ffmpeg) throw new MediaError("ffmpeg not found; install ffmpeg to extract boundary frames", 2);
  requireFile(videoPath, "video");
  // Seek near the end for the last frame so long clips do not decode from zero.
  const args = at === "last"
    ? ["-y", "-sseof", "-0.1", "-i", videoPath, "-update", "1", "-frames:v", "1", out]
    : ["-y", "-i", videoPath, "-frames:v", "1", out];
  runTool(tools.ffmpeg, "ffmpeg", args, PROBE_TIMEOUT_MS, opts.env);
  return { out };
}

export function verifySeam(clipA, clipB, opts = {}) {
  const threshold = opts.threshold ?? DEFAULT_SSIM_THRESHOLD;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    throw new MediaError("--threshold must be between 0 and 1");
  }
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
    const args = ["-i", frameA, "-i", frameB, "-filter_complex", "ssim", "-f", "null", "-"];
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
  if (width !== undefined && (!Number.isInteger(width) || width <= 0)) {
    throw new MediaError("--width must be a positive integer");
  }
  if (!Number.isInteger(gop) || gop <= 0) throw new MediaError("--gop must be a positive integer");
  const tools = opts.tools ?? findMediaTools(opts.env);
  if (!tools.ffmpeg) throw new MediaError("ffmpeg not found; install ffmpeg to encode clips", 2);
  requireFile(videoPath, "video");

  const isWebm = extname(out).toLowerCase() === ".webm";
  const args = ["-y", "-i", videoPath, "-an"];
  if (width !== undefined) args.push("-vf", `scale=${width}:-2`);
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
  const tools = opts.tools ?? findMediaTools(opts.env);
  if (!tools.ffmpeg) throw new MediaError("ffmpeg not found; install ffmpeg to extract poster frames", 2);
  requireFile(videoPath, "video");
  const args = ["-y", "-i", videoPath, "-frames:v", "1", "-q:v", "4", out];
  runTool(tools.ffmpeg, "ffmpeg", args, PROBE_TIMEOUT_MS, opts.env);
  return { out };
}

function readFlag(args, flag) {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value === undefined) throw new MediaError(`missing value for ${flag}`);
  return value;
}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!command) throw new MediaError("usage: scroll-media.mjs <probe|frame|verify-seam|encode|poster> ...");
  if (command === "probe") {
    assertSafePath(rest[0], "video");
    return { command, video: rest[0] };
  }
  if (command === "frame") {
    assertSafePath(rest[0], "video");
    const at = readFlag(rest.slice(1), "--at");
    const out = readFlag(rest.slice(1), "--out");
    if (at !== "first" && at !== "last") throw new MediaError("--at must be first or last");
    if (!out) throw new MediaError("--out is required");
    assertSafePath(out, "output");
    return { command, video: rest[0], at, out };
  }
  if (command === "verify-seam") {
    assertSafePath(rest[0], "clipA");
    assertSafePath(rest[1], "clipB");
    const rawThreshold = readFlag(rest.slice(2), "--threshold");
    const threshold = rawThreshold === undefined ? DEFAULT_SSIM_THRESHOLD : Number(rawThreshold);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
      throw new MediaError("--threshold must be between 0 and 1");
    }
    const outDir = readFlag(rest.slice(2), "--out-dir");
    if (outDir !== undefined) assertSafePath(outDir, "out-dir");
    return { command, clipA: rest[0], clipB: rest[1], threshold, outDir };
  }
  if (command === "encode") {
    assertSafePath(rest[0], "video");
    const out = readFlag(rest.slice(1), "--out");
    if (!out) throw new MediaError("--out is required");
    assertSafePath(out, "output");
    const rawWidth = readFlag(rest.slice(1), "--width");
    const width = rawWidth === undefined ? undefined : Number(rawWidth);
    if (width !== undefined && (!Number.isInteger(width) || width <= 0)) {
      throw new MediaError("--width must be a positive integer");
    }
    const rawGop = readFlag(rest.slice(1), "--gop");
    const gop = rawGop === undefined ? 1 : Number(rawGop);
    if (!Number.isInteger(gop) || gop <= 0) throw new MediaError("--gop must be a positive integer");
    return { command, video: rest[0], out, width, gop };
  }
  if (command === "poster") {
    assertSafePath(rest[0], "video");
    const out = readFlag(rest.slice(1), "--out");
    if (!out) throw new MediaError("--out is required");
    assertSafePath(out, "output");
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
