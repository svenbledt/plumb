import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  encodeClip,
  extractFrame,
  extractPoster,
  findMediaTools,
  parseArgs,
  probe,
  verifySeam,
} from "../scripts/scroll-media.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "..", "scripts", "scroll-media.mjs");
const fakeMedia = join(here, "fixtures", "fake-media.mjs");

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), "plumb-scroll-media-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("findMediaTools accepts absolute overrides and ignores missing or relative ones", () => {
  const found = findMediaTools({ PLUMB_FFMPEG: fakeMedia, PLUMB_FFPROBE: fakeMedia, PATH: "" });
  assert.equal(found.ffmpeg, fakeMedia);
  assert.equal(found.ffprobe, fakeMedia);

  const relative = findMediaTools({ PLUMB_FFMPEG: "ffmpeg", PLUMB_FFPROBE: "./ffprobe", PATH: "" });
  assert.equal(relative.ffmpeg, null);
  assert.equal(relative.ffprobe, null);

  const missing = findMediaTools({ PLUMB_FFMPEG: join(here, "no-such-bin"), PATH: "" });
  assert.equal(missing.ffmpeg, null);
});

test("parseArgs rejects flag-injection paths, protocol prefixes, unknown flags, and invalid option values", () => {
  assert.throws(() => parseArgs(["probe", "-i"]), /path/i);
  assert.throws(() => parseArgs(["frame", "clip.mp4", "--at", "middle", "--out", "out.png"]), /first or last/i);
  assert.throws(() => parseArgs(["frame", "clip.mp4", "--at", "first"]), /--out/i);
  assert.throws(() => parseArgs(["frame", "clip.mp4", "--at", "first", "--out", "out.jpg"]), /extension|\.png/i);
  assert.throws(() => parseArgs(["encode", "clip.mp4", "--out", "out.mp4", "--width", "0"]), /width/i);
  assert.throws(() => parseArgs(["encode", "clip.mp4", "--out", "out.mp4", "--gop", "-2"]), /gop/i);
  assert.throws(() => parseArgs(["encode", "clip.mp4", "--out", "out.mkv"]), /extension|\.mp4/i);
  assert.throws(() => parseArgs(["encode", "clip.mp4", "--out", "http://example.com/out.mp4"]), /path|protocol/i);
  assert.throws(() => parseArgs(["encode", "clip.mp4", "--out", "pipe:1"]), /path|protocol/i);
  assert.throws(() => parseArgs(["verify-seam", "a.mp4", "b.mp4", "--threshold", "1.5"]), /threshold/i);
  assert.throws(() => parseArgs(["verify-seam", "a.mp4", "b.mp4", "--threshold", ""]), /threshold/i);
  assert.throws(() => parseArgs(["poster", "clip.mp4", "--out", "-bad.webp"]), /path/i);
  assert.throws(() => parseArgs(["poster", "clip.mp4", "--out", "out.gif"]), /extension|\.webp/i);
  assert.throws(() => parseArgs(["probe", "clip.mp4", "--bogus"]), /unknown|unexpected/i);
});

test("missing ffmpeg or ffprobe fails cleanly with a clear one-line message", () => {
  assert.throws(
    () => probe("clip.mp4", { tools: { ffmpeg: null, ffprobe: null } }),
    /ffprobe not found/,
  );
  assert.throws(
    () => encodeClip("clip.mp4", { out: "out.mp4", tools: { ffmpeg: null, ffprobe: fakeMedia } }),
    /ffmpeg not found/,
  );
});

test("probe parses width, height, fps, duration, codec, and keyframeInterval from ffprobe JSON", () => {
  withTempDir((dir) => {
    const clip = join(dir, "scene.mp4");
    writeFileSync(clip, "stub");
    const info = probe(clip, { tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia } });
    assert.deepEqual(info, { width: 1920, height: 1080, fps: 24, duration: 4, codec: "h264", keyframeInterval: 3 });
    assert.throws(() => probe(dir, { tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia } }), /file/i);
  });
});

test("extractFrame extracts first frame and true last frame without stopping early", () => {
  withTempDir((dir) => {
    const clip = join(dir, "scene.mp4");
    const firstOut = join(dir, "first.png");
    const lastOut = join(dir, "last.png");
    writeFileSync(clip, "stub");

    extractFrame(clip, { at: "first", out: firstOut, tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia } });
    const firstArgs = JSON.parse(readFileSync(firstOut, "utf8")).argv;
    assert.ok(firstArgs.includes("-frames:v") && firstArgs.includes("1"));
    assert.ok(!firstArgs.includes("-sseof"));

    extractFrame(clip, { at: "last", out: lastOut, tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia } });
    const lastArgs = JSON.parse(readFileSync(lastOut, "utf8")).argv;
    assert.ok(lastArgs.includes("-sseof"));
    assert.ok(lastArgs.includes("-update"));
    assert.ok(!lastArgs.includes("-frames:v"), "last frame must overwrite through EOF, not stop at frame 1");
  });
});

test("verifySeam passes above threshold, fails below threshold keeping PNGs, and fails on unparseable SSIM", () => {
  withTempDir((dir) => {
    const a = join(dir, "a.mp4");
    const b = join(dir, "b.mp4");
    writeFileSync(a, "stub");
    writeFileSync(b, "stub");

    const ok = verifySeam(a, b, {
      threshold: 0.95,
      tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia },
      env: { ...process.env, FAKE_SSIM: "0.985000" },
    });
    assert.equal(ok.pass, true);
    assert.equal(ok.ssim, 0.985);

    const outDir = join(dir, "seam-debug");
    const fail = verifySeam(a, b, {
      threshold: 0.95,
      outDir,
      tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia },
      env: { ...process.env, FAKE_SSIM: "0.720000" },
    });
    assert.equal(fail.pass, false);
    assert.equal(fail.ssim, 0.72);
    assert.ok(existsSync(fail.frameA));
    assert.ok(existsSync(fail.frameB));

    assert.throws(
      () => verifySeam(a, b, {
        tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia },
        env: { ...process.env, FAKE_UNPARSEABLE: "1" },
      }),
      /could not read SSIM/i,
    );
  });
});

test("encodeClip and extractPoster handle even scaling, webm, webp quality, and real error lines", () => {
  withTempDir((dir) => {
    const clip = join(dir, "raw.mp4");
    const out = join(dir, "scrub.mp4");
    const webmOut = join(dir, "scrub.webm");
    const posterWebp = join(dir, "poster.webp");
    const posterJpg = join(dir, "poster.jpg");
    writeFileSync(clip, "stub");

    encodeClip(clip, { out, width: 1281, gop: 2, tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia } });
    const encArgs = JSON.parse(readFileSync(out, "utf8")).argv;
    assert.ok(encArgs.includes("-an"));
    assert.ok(encArgs.includes("yuv420p"));
    assert.ok(encArgs.includes("+faststart"));
    assert.equal(encArgs[encArgs.indexOf("-g") + 1], "2");
    assert.ok(encArgs.some((arg) => arg.includes("scale=1280:-2")));

    encodeClip(clip, { out: webmOut, tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia } });
    const webmArgs = JSON.parse(readFileSync(webmOut, "utf8")).argv;
    assert.ok(webmArgs.includes("libvpx-vp9"));

    extractPoster(clip, { out: posterWebp, tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia } });
    const webpArgs = JSON.parse(readFileSync(posterWebp, "utf8")).argv;
    assert.ok(webpArgs.includes("libwebp") && webpArgs.includes("-quality"));

    extractPoster(clip, { out: posterJpg, tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia } });
    const jpgArgs = JSON.parse(readFileSync(posterJpg, "utf8")).argv;
    assert.ok(jpgArgs.includes("-q:v"));

    assert.throws(
      () => encodeClip(clip, { out, tools: { ffmpeg: fakeMedia, ffprobe: fakeMedia }, env: { ...process.env, FAKE_FAIL: "1" } }),
      /simulated codec failure/,
    );
  });
});

test("CLI runs subcommands and exits non-zero on seam failure or missing tools", () => {
  withTempDir((dir) => {
    const a = join(dir, "a.mp4");
    const b = join(dir, "b.mp4");
    writeFileSync(a, "stub");
    writeFileSync(b, "stub");

    const env = { ...process.env, PLUMB_FFMPEG: fakeMedia, PLUMB_FFPROBE: fakeMedia };
    const probed = spawnSync(process.execPath, [script, "probe", a], { encoding: "utf8", env });
    assert.equal(probed.status, 0);
    assert.equal(JSON.parse(probed.stdout).width, 1920);

    const badSeam = spawnSync(
      process.execPath,
      [script, "verify-seam", a, b, "--threshold", "0.95"],
      { encoding: "utf8", env: { ...env, FAKE_SSIM: "0.70" } },
    );
    assert.equal(badSeam.status, 1);
    assert.match(badSeam.stdout, /fail/i);

    const noTools = spawnSync(
      process.execPath,
      [script, "probe", a],
      { encoding: "utf8", env: { PATH: "" } },
    );
    assert.equal(noTools.status, 2);
    assert.match(noTools.stderr, /ffprobe not found/);
  });
});
