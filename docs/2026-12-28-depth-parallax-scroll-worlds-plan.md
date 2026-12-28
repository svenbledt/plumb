# Depth, Parallax, and 3D Scrolling Worlds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add native depth, parallax, scrollytelling, 2.5D/WebGPU-POM, and 3D scrolling-world capabilities to Plumb, backed by a Node `ffmpeg`/`ffprobe` media helper and a browser-tested scroll-as-playhead runtime.

**Architecture:** Keep `skills/design/techniques.md` lean as a router to three focused on-demand guides (`depth-and-scroll.md`, `parallax-webgl.md`, `scroll-world.md`). Pair the prose guides with two zero-dependency modules: `scripts/scroll-media.mjs` (wrapping `ffprobe`/`ffmpeg` safely via `onPath` for probing, boundary-frame extraction, SSIM seam verification, dense-keyframe encoding, and posters) and `scripts/scroll-world-engine.js` (a portable JS runtime supporting storyboard mode, blob-preloaded video scrubbing, mobile 9:16 switching, and `prefers-reduced-motion` still chapters).

**Tech Stack:** Node.js 20+ (built-in modules only, `node:test`), vanilla ES module JavaScript (browser runtime), `ffmpeg`/`ffprobe` (optional user-installed CLI), Markdown skill files.

**Spec:** [docs/2026-12-28-depth-parallax-scroll-worlds.md](2026-12-28-depth-parallax-scroll-worlds.md)

## Global Constraints

- **Node 20+, built-in modules only:** No npm dependencies in `scripts/` or `tests/`.
- **Comment budget (`.claude/rules/hooks.md`):** Comments say why, in at most two lines.
- **Process security (`.claude/rules/hooks.md`):** Never start `ffmpeg`/`ffprobe` by bare name or through a shell; resolve via `scripts/on-path.mjs` (or validated absolute `PLUMB_FFMPEG`/`PLUMB_FFPROBE` override), pass argument arrays, validate CLI args first, and enforce timeouts.
- **Testable layout (`.claude/rules/hooks.md`):** Export logic functions and gate CLI execution behind `isMain(import.meta.url)` (`scripts/is-main.mjs`). Unit tests must pass without `ffmpeg` installed.
- **Plumb prose rules (`.claude/rules/skills.md`, `.claude/rules/design-guidance.md`):** Original text in Plumb's plain colleague voice; direction-first with 2–4 differing options plus `"none"`; credit inspiring repos in `README.md`.
- **Commits (`.claude/rules/commits.md`):** Conventional Commits, <= 72 chars first line, no AI attribution or tool trailers, `claude plugin validate .` and `node --test "tests/*.test.mjs"` pass.

## Review Focus

1. **Missing `ffmpeg` or `ffprobe` (or only one present):** `scroll-media.mjs` reports a clear one-line error and exits non-zero without spawning a bare command or throwing an uncaught `ENOENT` stack trace. (Pinned in Task 1)
2. **Malformed or flag-injection CLI inputs to `scroll-media.mjs`:** Paths starting with `-`, invalid `--at` values, non-positive `--width`/`--gop`, or out-of-range `--threshold` are rejected with exit code 1 before any subprocess runs. (Pinned in Task 1)
3. **Failed or unparseable SSIM seam check (`verify-seam`):** Exits non-zero, prints the score or failure reason, and preserves both extracted boundary PNGs in `--out-dir` for visual inspection. (Pinned in Task 1)
4. **Overscroll (`< 0` / `> 1`) and `prefers-reduced-motion: reduce` in `scroll-world-engine.js`:** Clamps progress to `[0, 1]` without `NaN` timestamps, and renders still chapter states without video scrubbing under reduced motion. (Pinned in Task 3)
5. **Missing `mobileSrc` on a chapter in `scroll-world-engine.js`:** Falls back cleanly to desktop `src` (or `poster`) on narrow viewports rather than requesting `undefined`. (Pinned in Task 3)

---

### Task 1: Media helper `scripts/scroll-media.mjs` and tests

**Files:**
- Create: `scripts/scroll-media.mjs`
- Create: `tests/fixtures/fake-media.mjs`
- Create: `tests/scroll-media.test.mjs`

**Interfaces:**
- Consumes: `onPath` from `scripts/on-path.mjs`; `isMain` from `scripts/is-main.mjs`.
- Produces:
  - `findMediaTools(env?: NodeJS.ProcessEnv, project?: string): { ffmpeg: string | null, ffprobe: string | null }`
  - `probe(videoPath: string, opts?: MediaRunOptions): ProbeResult`
  - `extractFrame(videoPath: string, opts: { at: "first" | "last", out: string } & MediaRunOptions): { out: string }`
  - `verifySeam(clipA: string, clipB: string, opts?: { threshold?: number, outDir?: string } & MediaRunOptions): { ssim: number, pass: boolean, threshold: number, frameA?: string, frameB?: string }`
  - `encodeClip(videoPath: string, opts: { out: string, width?: number, gop?: number } & MediaRunOptions): { out: string }`
  - `extractPoster(videoPath: string, opts: { out: string } & MediaRunOptions): { out: string }`
  - `parseArgs(argv: string[]): ParsedCommand`
  - CLI subcommands: `probe`, `frame`, `verify-seam`, `encode`, `poster`.

- [ ] **Step 1: Create `tests/fixtures/fake-media.mjs`**

A small Node fixture that stands in for both `ffmpeg` and `ffprobe` in tests (no real `ffmpeg` needed). It inspects `process.argv` and environment variables (`FAKE_SSIM`, `FAKE_FAIL`, `FAKE_UNPARSEABLE`):
- When invoked with `-print_format json` (ffprobe), writes valid ffprobe JSON (`streams[0]` with `width: 1920`, `height: 1080`, `r_frame_rate: "24/1"`, `codec_name: "h264"`, `format.duration: "4.000"`).
- When invoked with `-filter_complex` containing `ssim`, writes `All:${process.env.FAKE_SSIM ?? "0.992000"}` to stderr (or garbage when `FAKE_UNPARSEABLE=1`).
- When invoked with an output path (`.png`, `.mp4`, `.webm`, `.webp`, `.jpg`), writes a small non-empty marker file containing the received argv JSON so tests can assert exact flags and file creation.
- Exits 1 when `FAKE_FAIL=1`.

- [ ] **Step 2: Write the failing tests in `tests/scroll-media.test.mjs`**

Cover:
1. `findMediaTools`: resolves `PLUMB_FFMPEG`/`PLUMB_FFPROBE` only when absolute and existing; returns `null` when missing; never uses bare names.
2. `parseArgs` validation (Review Focus #2): rejects paths starting with `-`, invalid `--at`, non-positive `--width` or `--gop`, out-of-range `--threshold` (`< 0` or `> 1`), missing required flags.
3. Missing tool error (Review Focus #1): running `probe` or `encode` with `{ ffmpeg: null, ffprobe: null }` throws/exits non-zero with a clear one-line message naming the missing program.
4. `probe`: parses width, height, fps, duration, codec from fake `ffprobe` JSON.
5. `extractFrame`: passes `-sseof` for `--at last` and `-vf select=eq(n\,0)` (or `-vframes 1` at start) for `--at first`, writes PNG output.
6. `verifySeam` (Review Focus #3): passes when `FAKE_SSIM=0.985` against default threshold (`0.95`); fails with `pass: false` (and CLI exit code 1) when `FAKE_SSIM=0.72`, saving both `frameA` and `frameB` PNGs into `--out-dir`; fails cleanly when `FAKE_UNPARSEABLE=1`.
7. `encodeClip`: passes `-an`, `-pix_fmt yuv420p`, `-movflags +faststart`, `-g <gop>` (default `1`), optional scale filter for `--width`, writes output file.
8. `extractPoster`: writes `.webp` or `.jpg` poster frame.
9. CLI end-to-end via `spawnSync(process.execPath, [script, ...])` with `PLUMB_FFMPEG` and `PLUMB_FFPROBE` pointing to `tests/fixtures/fake-media.mjs`.

- [ ] **Step 3: Run the tests to verify they fail**

Run: `node --test "tests/scroll-media.test.mjs"`
Expected: FAIL (`Cannot find module '../scripts/scroll-media.mjs'`).

- [ ] **Step 4: Implement `scripts/scroll-media.mjs`**

Implement all exported functions and the `isMain` CLI entry point:
- `findMediaTools`: checks `PLUMB_FFMPEG` / `PLUMB_FFPROBE` (must be absolute and runnable file, or `.mjs` for tests) before falling back to `onPath("ffmpeg")` / `onPath("ffprobe")`.
- Subprocess runner: runs binary directly via `spawnSync(bin, args, { encoding: "utf8", timeout, windowsHide: true })` (or `process.execPath, [bin, ...args]` when `bin` ends with `.mjs`), never `shell: true`.
- `verifySeam`: extracts `clipA` last frame and `clipB` first frame into a temp dir (or `--out-dir`), runs `ffmpeg -i frameA -i frameB -filter_complex ssim -f null -`, parses `All:([0-9.]+)` from stderr, returns `{ ssim, pass, threshold, frameA, frameB }`, cleans up temp dir only when `--out-dir` was not passed and `pass === true` (if `pass === false` and `--out-dir` was given, keeps both PNGs).
- Enforce the comment budget: every comment says why, at most two lines.

- [ ] **Step 5: Run tests to verify they pass**

Run: `node --test "tests/scroll-media.test.mjs"`
Expected: PASS (all tests green).

- [ ] **Step 6: Commit**

```bash
git add scripts/scroll-media.mjs tests/fixtures/fake-media.mjs tests/scroll-media.test.mjs
git commit -m "feat(scroll-media): add ffmpeg/ffprobe helper for scroll worlds"
```

---

### Task 2: Optional `ffmpeg`/`ffprobe` check in `doctor.mjs` and `setup/SKILL.md`

**Files:**
- Modify: `scripts/doctor.mjs`
- Modify: `tests/doctor.test.mjs`
- Modify: `skills/setup/SKILL.md`

**Interfaces:**
- Consumes: `findMediaTools` from `scripts/scroll-media.mjs`.
- Produces: `mediaCheck(tools?: { ffmpeg: string | null, ffprobe: string | null }, version?: string | null): { name: "media", ok: boolean, detail: string }` exported from `scripts/doctor.mjs`.

- [ ] **Step 1: Write the failing test in `tests/doctor.test.mjs`**

Add tests for `mediaCheck`:
- Both missing -> `{ name: "media", ok: false, detail: ... }` matching `/needed only for 3D scrolling worlds/`.
- Only `ffmpeg` present, `ffprobe` missing -> `ok: false`, detail mentions `ffprobe`.
- Both present -> `ok: true`, detail includes path and version (or `version unknown`).
- Update the existing `"the report has one line per check"` test from 5 lines to 6 lines, asserting line 5 matches `/^(ok {5}|missing) media: /`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "tests/doctor.test.mjs"`
Expected: FAIL (`mediaCheck` is not exported / line count mismatch).

- [ ] **Step 3: Implement `mediaCheck` in `scripts/doctor.mjs` and update `skills/setup/SKILL.md`**

- In `scripts/doctor.mjs`: import `findMediaTools` from `./scroll-media.mjs`, export `mediaCheck(tools = findMediaTools(), version = tools.ffmpeg ? firstLine(tools.ffmpeg, ["-version"]) : null)`, and include `mediaCheck()` in the `isMain` `report([...])` array. Keep comments <= 2 lines.
- In `skills/setup/SKILL.md`: add one row to the check table for `ffmpeg` (includes `ffprobe`), checked via `doctor.mjs` (`media:` line), used for processing clips and verifying seams in 3D scrolling worlds, and one bullet under "What each one takes" with per-OS install commands (`winget install Gyan.FFmpeg`, `brew install ffmpeg`, `apt`/`dnf`/`pacman`) stating it only counts as missing when building a 3D scrolling world.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test "tests/doctor.test.mjs"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/doctor.mjs tests/doctor.test.mjs skills/setup/SKILL.md
git commit -m "feat(setup): check optional ffmpeg and ffprobe in doctor and setup"
```

---

### Task 3: Portable scroll-as-playhead runtime `scripts/scroll-world-engine.js` and browser tests

**Files:**
- Create: `scripts/scroll-world-engine.js`
- Create: `tests/scroll-world-engine.test.mjs`

**Interfaces:**
- Consumes: Browser DOM APIs (`window`, `matchMedia`, `fetch`, `URL.createObjectURL`, `requestAnimationFrame`); `startBrowser` from `tests/browser.mjs` and `findBrowser` from `scripts/screenshot.mjs` in tests.
- Produces:
  - `mapScrollToChapter(progress: number, chapters: Array<{ id: string, weight?: number }>): { index: number, chapter: object, localProgress: number, globalProgress: number }`
  - `selectChapterSource(chapter: { src?: string, mobileSrc?: string, poster?: string }, isMobile: boolean): string | null`
  - `createScrollWorld(options: { container: HTMLElement, chapters: Chapter[], mode?: "storyboard" | "video", mobileBreakpoint?: number, onChapterChange?: Function, onProgress?: Function }): { update(): void, destroy(): void, getState(): object }`

- [ ] **Step 1: Write the failing tests in `tests/scroll-world-engine.test.mjs`**

1. Pure unit tests (always run, no browser needed):
   - `mapScrollToChapter`: maps `0`, `0.5`, `1` across equal and weighted chapters; clamps overscroll (`-0.25` -> `0`, `1.4` -> `1`) with no `NaN` (Review Focus #4); handles single-chapter array.
   - `selectChapterSource`: picks `mobileSrc` on mobile when present, falls back to `src` (then `poster`, then `null`) when `mobileSrc` is omitted (Review Focus #5).
2. Headless browser tests using `startBrowser(findBrowser())` (skip cleanly if no Chromium/Chrome/Edge is installed):
   - Serve a tiny local HTTP test page loading `scripts/scroll-world-engine.js` with 3 chapters.
   - Verify storyboard mode updates active chapter overlay and progress as `window.scrollTo` moves down the page.
   - Verify `prefers-reduced-motion: reduce` (emulated via `Emulation.setEmulatedMedia` or mocked `matchMedia`) activates still-chapter mode (`reducedMotion: true`) without scrubbing video timestamps (Review Focus #4).
   - Verify mobile viewport width (`390px`) selects `mobileSrc` when provided and falls back to `src` when absent (Review Focus #5).
   - Verify `destroy()` cleans up listeners cleanly.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "tests/scroll-world-engine.test.mjs"`
Expected: FAIL (`Cannot find module '../scripts/scroll-world-engine.js'`).

- [ ] **Step 3: Implement `scripts/scroll-world-engine.js`**

Write a clean, zero-dependency browser ES module:
- Exports `mapScrollToChapter`, `selectChapterSource`, and `createScrollWorld`.
- Storyboard mode: renders each chapter's `poster` / still or invokes a chapter `render(ctx, localProgress)` hook on a `<canvas>`, updating `[data-chapter]` active state and `aria-current`.
- Video mode: preloads active + next chapter clips via `fetch` -> `Blob` -> `URL.createObjectURL` for stutter-free seeking, lazy-loads later clips as scroll nears them, maps `localProgress * duration` to `video.currentTime` inside a `requestAnimationFrame` tick (guarding against `NaN` / unloaded `duration`), and switches cleanly to still posters under `prefers-reduced-motion: reduce`.
- Works without `localStorage` or cookies (compatible with Plumb's sandboxed preview frame).
- Obey the comment budget: comments say why, <= 2 lines.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test "tests/scroll-world-engine.test.mjs"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/scroll-world-engine.js tests/scroll-world-engine.test.mjs
git commit -m "feat(scroll-world): add portable scroll-as-playhead runtime and tests"
```

---

### Task 4: Skill guides (`techniques.md`, `depth-and-scroll.md`, `parallax-webgl.md`, `scroll-world.md`)

**Files:**
- Modify: `skills/design/techniques.md`
- Create: `skills/design/depth-and-scroll.md`
- Create: `skills/design/parallax-webgl.md`
- Create: `skills/design/scroll-world.md`

**Interfaces:**
- Consumes: `scripts/scroll-media.mjs` CLI subcommands (`probe`, `frame`, `verify-seam`, `encode`, `poster`) and `scripts/scroll-world-engine.js` (`createScrollWorld`, storyboard/video modes).
- Produces: On-demand design and implementation guides referenced from `skills/design/techniques.md` and `skills/design/implementing.md`.

- [ ] **Step 1: Update `skills/design/techniques.md`**

- Update `Last reviewed: 2026-12-28`.
- Keep the file lean. Refine **Depth and scroll** and **Three dimensions** to name the five distinct tiers (rate-differential/sticky scroll, scrollytelling data narratives, layered 2.5D PNG/WebGL scenes, shader-level Parallax Occlusion Mapping, and 3D scrolling worlds) and tell the agent which sibling file to read *only* when the direction calls for that tier: `depth-and-scroll.md`, `parallax-webgl.md`, or `scroll-world.md`.

- [ ] **Step 2: Write `skills/design/depth-and-scroll.md`**

Cover in Plumb's plain, colleague-to-colleague voice (no copied prose):
- Rate-differential parallax and sticky scenes (CSS `animation-timeline: scroll()` / `view()` first, `IntersectionObserver` / `requestAnimationFrame` fallbacks, compositor-only `transform`/`opacity`, strict anti-scrolljacking).
- Scrollytelling and data narratives (sticky stage + narrative steps, Hook → Context → Progression → Insight → Resolution, legible resting state at every stop, progressive chart/map/camera states, mobile collapse).
- `prefers-reduced-motion: reduce` requirements and how to check in the preview.

- [ ] **Step 3: Write `skills/design/parallax-webgl.md`**

Cover:
- Layered 2.5D PNG / WebGL scenes: Three.js `PlaneGeometry` Z-stacking, frustum-fit scaling so edges never show, mandatory `texture.colorSpace = THREE.SRGBColorSpace`, pointer + scroll parallax with `lerp` smoothing, touch/keyboard/reduced-motion fallbacks, and alpha-transparent cutout asset capability check (with live lookup & recommendations if the user's tools cannot produce clean transparent layers).
- Shader-level surface depth (Parallax Occlusion Mapping): Three.js WebGPU + TSL tangent-space view/light transforms, view-angle-adaptive ray marching, binary/linear refinement, self-shadowing secondary ray, silhouette UV clipping, mipmap/gradient handling, WebGL normal-map + static image fallback, and height/normal map capability check & recommendations.

- [ ] **Step 4: Write `skills/design/scroll-world.md`**

Cover the complete native 3D scrolling-world workflow:
1. Storyboard & scene arc (3–6 chapters, copy beats, desktop 16:9 + optional native 9:16 mobile chain—no silent center-cropping).
2. The 3-piece chain (stills → dives → connectors) and the mandatory boundary-frame seam rule (`node "<scripts>/scroll-media.mjs" frame` + `verify-seam`).
3. Asset generation & capability check: inspect session MCPs/tools first; check for consistent stills and **start+end frame conditioning** for connectors; if missing or insufficient, explain *why*, look up current recommended generators/MCPs (or mark as from memory when offline), offer 2–3 concrete options with trade-offs and a recommendation, and guide setup or browser generation.
4. Two-stage design workflow: build the interactive storyboarded preview first using `scripts/scroll-world-engine.js` in `mode: "storyboard"` so the user approves pacing and copy before spending generation credits; on approval, ask whether to generate/encode real clips now (`mode: "video"`) or close with the storyboard spec in `DESIGN.md` and generate during implementation.
5. Media encoding via `scripts/scroll-media.mjs` (`probe`, `encode`, `poster`), hosted-preview 100 MB budget warning, and `prefers-reduced-motion: reduce` still-chapter verification.

- [ ] **Step 5: Validate manifests and run tests**

Run: `node --test "tests/*.test.mjs"`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add skills/design/techniques.md skills/design/depth-and-scroll.md skills/design/parallax-webgl.md skills/design/scroll-world.md
git commit -m "feat(design): add depth, parallax, WebGL, and 3D scroll-world guides"
```

---

### Task 5: Design file, implementing hand-off, repo docs, and full validation

**Files:**
- Modify: `skills/design/design-file.md`
- Modify: `skills/design/implementing.md`
- Modify: `CLAUDE.md`
- Modify: `README.md`

- [ ] **Step 1: Update `skills/design/design-file.md` and `skills/design/implementing.md`**

- In `skills/design/design-file.md`: under `Motion`, note that complex depth/scroll techniques record their chapter/scene map, asset specs (aspect ratio, layer list, clip chain, or deferred storyboard/prompt spec), runtime parameters (lerp, GOP/encoding target), and reduced-motion fallback.
- In `skills/design/implementing.md`: add a short requirement for deferred depth/scroll assets—when `DESIGN.md` records a storyboard-stage 3D scrolling world (or 2.5D/POM asset set), follow `scroll-world.md` (or `parallax-webgl.md`) for asset generation, `scroll-media.mjs` seam verification/encoding, and integrating `scripts/scroll-world-engine.js`, passing that requirement into Superpowers' plan when Superpowers is installed.

- [ ] **Step 2: Update `CLAUDE.md` and `README.md`**

- In `CLAUDE.md`: add `scripts/scroll-media.mjs` and `scripts/scroll-world-engine.js` to the Layout block and update the `skills/design/*.md` summary line.
- In `README.md`: mention the expanded depth/scroll capabilities (including 3D scrolling worlds and optional `ffmpeg` in "What it uses") and credit the inspiring open-source sources (`oso95/scroll-world`, JudyZZ's Three.js Parallax skill, Three.js WebGPU/TSL POM patterns, and scrollytelling/parallax references) per `.claude/rules/skills.md`.

- [ ] **Step 3: Run full test suite and plugin validations**

Run:
- `node --test "tests/*.test.mjs"`
- `claude plugin validate .` (when `claude` CLI is installed)
- `agy plugin validate .` (when `agy` CLI is installed)
Expected: All tests and plugin validations pass.

- [ ] **Step 4: Commit**

```bash
git add skills/design/design-file.md skills/design/implementing.md CLAUDE.md README.md
git commit -m "docs: document depth, parallax, and scroll-world capabilities"
```
