# Depth, Parallax, and 3D Scrolling Worlds

Status: approved by the owner 2026-12-28. Lines marked *(call)* were filled in by the author.

## Intent

Plumb's [techniques.md](../skills/design/techniques.md) currently summarizes "Depth and scroll" and "Three dimensions" in one short paragraph each. When a design direction genuinely calls for rich scroll depth, layered 2.5D parallax, shader-level relief, scrollytelling data narratives, or a continuous 3D scroll-scrubbed world, the agent lacks the concrete craft, pipeline discipline, and tooling to offer distinct choices and build them properly.

This design brings the full spectrum of depth, parallax, and 3D scrolling-world capabilities natively into Plumb—in Plumb's own voice and architecture—so Plumb offers a wider variety of real design choices and executes complex ones end to end without bundling third-party skills.

## Decided by the owner (2026-12-28)

- Implement identical capabilities natively inside Plumb; do not bundle third-party skills or wire up an external MCP skill-sync hub.
- Give users a genuine variety of depth and parallax choices during design decisions, and ensure complex requests—especially 3D scrolling worlds—are implemented properly rather than sketched superficially.
- Keep asset generation for 3D scrolling worlds (and 2.5D/POM assets) backend-agnostic: use existing MCPs or tools in the user's session when they fit, and when the user has none—or what they have cannot produce the required quality or capability—recommend concrete generators/MCPs to the user and guide them through using or setting one up.
- For 3D scrolling worlds built from scratch, offer real clip generation and `ffmpeg` encoding as an optional second stage inside `/plumb:design` after storyboard approval, and also support deferring it to implementation (`implementing.md`) if the user prefers to close on the storyboard spec first.

## Goals, non-goals, and anti-goals

- **Goals:**
  - Expand Plumb's depth/parallax/scroll vocabulary into five distinct, concrete tiers that differ in kind, cost, and craft.
  - Provide complete, actionable design-to-implementation guides for each tier, loaded only when the direction calls for it so everyday runs stay lean.
  - Implement a reliable native workflow and Node helper script (`scripts/scroll-media.mjs`) for 3D scrolling worlds: storyboarding, the 3-piece chain (stills → dives → connectors), the frame-locked seam rule, scrub-friendly `ffmpeg` encoding, optional 9:16 mobile chains, and a portable scroll-as-playhead runtime.
  - Check session generation capabilities honestly and recommend concrete alternatives (looked up live when search/docs tools exist) when the user's current tools are missing or insufficient.
  - Work identically across Claude Code, Codex, and Antigravity with zero required external services.
- **Non-goals:**
  - Hard-coding paid third-party video-generation APIs (e.g., Higgsfield or Monid REST clients) or managing vendor API keys inside Plumb.
  - Replacing Plumb's direction-first philosophy with an effects menu.
  - Adding an MCP skill manager or vendoring third-party skill files.
- **Anti-goals (must not happen):**
  - Recommending heavy parallax or 3D scrolling worlds on pages whose purpose does not call for them.
  - Shipping broken seams (visible jumps between scroll-world clips), washed-out 2.5D PNG textures (missing `SRGBColorSpace`), scrolljacking that traps the user's scrollbar, or missing `prefers-reduced-motion` fallbacks.
  - Bloating `skills/design/techniques.md` so every routine UI run pays token cost for WebGPU shaders or `ffmpeg` pipelines.
  - Copying prose from external skill repositories (Plumb's text is its own; sources are credited in `README.md`).

## Constraints

- **Skill rules (`.claude/rules/skills.md`, `.claude/rules/design-guidance.md`):**
  - Keep `SKILL.md` and `techniques.md` short; place specialized material in sibling files pointed to with when to read them.
  - Every technique is offered from the direction, with 2–4 differing options, a recommendation, explicit cost (phone GPU, media weight, battery, reduced motion), and `"none"` always included.
  - Libraries, browser APIs, and recommended external generators/MCPs are looked up at recommendation time (or explicitly marked as from memory when offline).
- **Script and security rules (`.claude/rules/hooks.md`):**
  - Node built-in modules only; no npm dependencies.
  - Never invoke `ffmpeg` or `ffprobe` by bare name or through a shell; resolve via `scripts/on-path.mjs`, pass argument arrays, validate CLI inputs, and enforce timeouts.
  - Export testable functions behind `isMain` (`scripts/is-main.mjs`); unit tests in `tests/` must not require `ffmpeg` to be installed on the test machine (use a fake fixture script in `tests/fixtures/`).
- **Preview and hosting constraints (`scripts/preview-serving.mjs`, `docs/2026-12-26-hosted-preview.md`):**
  - Plumb's preview server already streams `.mp4`, `.webm`, `.png`, `.webp`, `.avif`, `.js`, and `.mjs`.
  - Hosted previews cap a release at 100 MB (and 1 MB chunks in the Durable Object), so scroll-world drafts with video assets must warn the user about total release weight if they plan to host the preview on Cloudflare.

## Approaches

- **Approach A — Native Plumb guides + Node media helper + shipped scroll-world runtime (picked by owner).**
  Keep `techniques.md` concise as the router, add three focused on-demand guides under `skills/design/` (`depth-and-scroll.md`, `parallax-webgl.md`, `scroll-world.md`), ship a zero-dependency scroll-as-playhead runtime (`scripts/scroll-world-engine.js`), and add `scripts/scroll-media.mjs` (plus optional `ffmpeg` checks in `doctor.mjs` and `setup/SKILL.md`, and a deferred-asset pointer in `implementing.md`) to handle `ffprobe`, boundary-frame extraction, seam verification, and scrub-friendly encoding. Asset generation stays backend-agnostic with live capability checks and recommendations.
  - *Trade-off:* Zero vendor lock-in, works across all three agents, and keeps Plumb's prose and architecture cohesive; users supply or install their own image/video generator when building a 3D scrolling world.
- **Approach B — Hybrid with external skill hand-off (dropped).**
  Cover lighter parallax natively and hand off `scroll-world` to `oso95/scroll-world` via install instructions.
  - *Why dropped:* Owner wants Plumb itself to implement the full capability natively rather than handing off to external skills.
- **Approach C — Bundle third-party skills or wire up an MCP skill hub (dropped).**
  - *Why dropped:* Violates Plumb's "own text" rule, introduces external service dependencies across agents, and risks competing prompts fighting Plumb's direction-first workflow.

## How it works

### 1. Concise routing in `skills/design/techniques.md`

Update `Last reviewed` to `2026-12-28` and keep `techniques.md` compact. Refine **Depth and scroll** and **Three dimensions** to distinguish the five concrete depth tiers and route to the specialized files *only* when the direction calls for them:

| Tier | What it delivers | Detailed guide |
| --- | --- | --- |
| Rate-differential & sticky scroll | Layered scroll speeds, sticky reveals, pinned sequences | `depth-and-scroll.md` |
| Scrollytelling & data narratives | Scroll-paced charts, maps, camera/state chapters | `depth-and-scroll.md` |
| Layered 2.5D PNG / WebGL scenes | Transparent cutout layers with pointer + scroll lerp depth | `parallax-webgl.md` |
| Shader-level surface depth (POM) | Real pixel-level relief, ray marching, self-shadowing (WebGPU/TSL) | `parallax-webgl.md` |
| 3D scrolling worlds | Continuous, cut-free scroll-scrubbed camera flight through pre-rendered scenes | `scroll-world.md` |

The existing rules in `techniques.md` stay intact: start from the direction, offer 2–4 distinct options plus `"none"`, state the real cost, and require `prefers-reduced-motion`.

### 2. Scroll depth & scrollytelling (`skills/design/depth-and-scroll.md`)

Read when the direction calls for scroll-driven pacing, layered parallax, or data narratives:

- **Rate-differential & sticky scenes:**
  - Prefer CSS scroll-driven animations (`animation-timeline: scroll()` / `view()`) where browser support fits; fall back to `IntersectionObserver` for one-shot reveals and `requestAnimationFrame` reading scroll position for continuous parallax.
  - Animate compositor-only properties (`transform`, `opacity`); avoid layout thrashing.
  - Never scrolljack (never hijack or trap native wheel/touch scrolling).
- **Scrollytelling & data narratives:**
  - Structure around a sticky visual stage (chart, map, diagram, or 3D camera viewport) paired with scrolling narrative steps (Hook → Context → Progression → Insight → Resolution).
  - Every step must be a legible, self-contained state if the reader stops scrolling mid-story.
  - Support progressive disclosure (highlighting series, shifting annotations, map camera `flyTo`/pitch/bearing transitions, or WebGL camera states) tied cleanly to step thresholds or scroll progress.
  - Mobile collapse: stack or pin cleanly on narrow viewports so text never obscures the active graphic.
- **Reduced motion:** Replace continuous displacement and camera flights with crisp cross-fades or static step states under `prefers-reduced-motion: reduce`.

### 3. 2.5D WebGL & shader parallax (`skills/design/parallax-webgl.md`)

Read when the direction calls for layered 2.5D artwork depth or material-level 3D relief:

- **Layered 2.5D PNG / WebGL scenes:**
  - Stack transparent PNG (or SVG-rasterized) cutout layers on Three.js `PlaneGeometry` planes ordered along Z, scaled to fill the camera frustum at each plane's depth so edges never expose the canvas background during movement.
  - Colour management: explicitly set `texture.colorSpace = THREE.SRGBColorSpace` (and renderer output color space) so artwork is never washed out.
  - Interaction & smoothing: drive subtle camera or plane offsets from both pointer position and scroll progress, smoothed every frame with `lerp` (damping) rather than raw snapping; map touch/tilt or scroll-only behaviour on touch devices and provide a calm static composition for keyboard / `prefers-reduced-motion`.
  - Asset capability check: requires clean alpha-transparent cutout layers (not flat rectangular JPEGs). If the user has no suitable generator/MCP for layered transparent assets, recommend current options (looked up live, or marked from memory).
- **Shader-level surface depth (Parallax Occlusion Mapping):**
  - For tactile materials (stone, paper emboss, brushed metal, architectural relief) without dense geometry.
  - Three.js WebGPU + TSL (Three.js Shading Language) pattern: transform view and light vectors into tangent space, ray-march the height map with a view-angle-adaptive step count (fewer steps head-on, more at grazing angles), refine the hit with linear/binary search to eliminate stepping, cast a secondary shadow ray for self-shadowing, clip out-of-bounds UVs at silhouettes, and handle texture gradients/mipmaps to avoid shimmering.
  - Always include a capability check and fallback: WebGL normal-map fallback when WebGPU is unavailable, and a static image fallback under `prefers-reduced-motion` or low-power devices.
  - Asset capability check: requires aligned albedo, grayscale height/depth, and normal maps; recommend current map-generation tools if missing.

### 4. 3D scrolling worlds (`skills/design/scroll-world.md`)

Read when the user chooses a continuous, scroll-scrubbed 3D camera flight (the native Plumb equivalent of `oso95/scroll-world`):

1. **Storyboard & scene architecture:**
   - Plan 3–6 distinct world chapters tied to the brand/product narrative, each with an entry still, a camera dive/action motion, and its copy overlay beats.
   - Decide early whether mobile gets a dedicated native **9:16 portrait chain** (recommended for mobile-heavy audiences) or a still-chapter / fallback experience—never awkwardly center-crop a 16:9 fly-through without telling the user what gets lost.
2. **The 3-piece chain & the seam rule:**
   - **Stills:** Establishing keyframe images for each scene.
   - **Dives:** Video clips flying into or through each scene from its establishing still.
   - **Connectors:** Transition clips bridging the exact last frame of clip *N* to the exact first frame of clip *N+1*.
   - **Seam rule (mandatory):** Before generating any connector clip, extract the exact ending frame of clip *N* and exact starting frame of clip *N+1* using `scripts/scroll-media.mjs frame`, and pass both as locked start/end boundary frames to the video generator. Verify seam continuity before accepting the chain.
3. **Asset generation & capability check (backend-agnostic + guided recommendations):**
   - First inspect what image and video generation tools/MCPs are already in the session.
   - Check them against the **hard capability requirements** for a 3D scrolling world:
     - Image generation with consistent art direction/aspect ratio (16:9 and optionally 9:16).
     - Image-to-video generation that supports **both start-frame and end-frame conditioning** (first+last keyframe lock) for seamless connectors—plain text-to-video or start-frame-only models cannot satisfy the seam rule cleanly.
   - If the session has no generator, or its current tool lacks start+end frame conditioning or sufficient visual consistency:
     - Tell the user plainly *why* the current setup falls short.
     - Look up current recommended video/image generators and MCP servers (using the session's search/docs tool; mark as from memory if offline), and present 2–3 concrete choices with trade-offs (cost, quality, start+end frame support, MCP vs. browser workflow) and a recommendation.
     - Let the user either connect/install one or generate the clips in their browser using Plumb's exact prompts and extracted boundary frames, then drop the clips into a working folder for Plumb to process.
4. **Media processing via `scripts/scroll-media.mjs`:**
   - Check `ffmpeg`/`ffprobe` availability (triggering `plumb:setup` if missing).
   - Inspect raw clips (`probe`), extract exact boundary frames (`frame`), encode scrub-friendly web deliverables (`encode`: dense keyframes / short GOP or all-intra H.264/WebM, stripped audio, web-ready bitrate and resolution caps for desktop and mobile), and extract poster frames for instant first paint and `prefers-reduced-motion`.
5. **Portable scroll-as-playhead runtime (`scripts/scroll-world-engine.js`) *(call)*:**
   - Shipped as a real, zero-dependency, framework-agnostic JavaScript module (`scripts/scroll-world-engine.js`) rather than only a prose pattern, so the agent does not reinvent video-scrubbing logic on every run.
   - Works directly inside `design/<screen>.html` (copied into `design/` or inlined) and drops cleanly into Next.js, Vue, Astro, or plain HTML during implementation.
   - Supports two modes behind one chapter config API:
     - **Storyboard mode:** drives generated/placeholder stills or procedural canvas scenes across chapters so the user approves pacing, typography, and copy overlays *before* spending credits generating video clips.
     - **Video mode:** maps `window.scrollY` progress across chapter segments to clip playback time (`video.currentTime` or decoded canvas frame) using blob preloading (`fetch` → `Blob` → `URL.createObjectURL`) for instant, stutter-free seeking, lazy-loads upcoming clips ahead of the viewport, swaps to the 9:16 chain on mobile when present, and renders crisp chapter stills + cross-fades under `prefers-reduced-motion: reduce`.
   - **Two-stage workflow:** In `/plumb:design`, Plumb first builds and previews the storyboarded version. Once the user approves pacing and copy, Plumb asks whether to generate and encode the real clips now (replacing storyboard mode with video mode in `design/<screen>.html` and re-verifying before closing `DESIGN.md`) or close with the approved storyboard/prompt spec in `DESIGN.md` and run generation/encoding later when building (`implementing.md`).
   - **Hosted preview warning *(call)*:** Remind the user that Cloudflare hosted previews cap a release at 100 MB, so multi-clip video drafts should either stay compressed well under that budget or be previewed locally / via tunnel.

### 5. Node media helper (`scripts/scroll-media.mjs`), runtime tests, `doctor.mjs`, and `setup/SKILL.md`

- **`scripts/scroll-media.mjs`** (Node built-ins only, `onPath` lookup for `ffmpeg` and `ffprobe`, no shell, argument validation, explicit timeouts, exported functions behind `isMain`):
  - `probe <video>`: runs `ffprobe` and prints JSON/summary of width, height, fps, duration, codec, and keyframe interval.
  - `frame <video> --at first|last --out <png>`: extracts the exact first or last frame of a clip as lossless PNG for the seam rule.
  - `verify-seam <clipA> <clipB> [--threshold <ssim>] [--out-dir <dir>]` *(call)*: extracts the last frame of `clipA` and first frame of `clipB`, compares them via `ffmpeg` SSIM, prints the score and `pass`/`fail` (non-zero exit on fail), and saves both PNGs to `--out-dir` when provided or on failure so the agent and user can inspect any mismatch visually.
  - `encode <video> --out <mp4|webm> [--width <px>] [--gop <frames>]`: re-encodes a clip for smooth bidirectional scroll scrubbing (no audio, `yuv420p`, `+faststart`, dense keyframes defaulting to `--gop 1` or configurable short GOP, sensible CRF/size balance).
  - `poster <video> --out <webp|jpg>`: extracts a compressed poster frame for instant first paint and reduced-motion fallback.
- **`scripts/doctor.mjs`:** Add an optional `mediaCheck()` checking `ffmpeg` and `ffprobe` via `onPath`. Output line: `ffmpeg` / `ffprobe` present or `"not found; needed only for 3D scrolling worlds"`.
- **`skills/setup/SKILL.md`:** Add `ffmpeg` (includes `ffprobe`) to the optional table with exact per-OS install commands (`winget install Gyan.FFmpeg`, `brew install ffmpeg`, `apt`/`dnf`/`pacman`), marked like `cloudflared` and `cf`: never counts as missing unless the user is building a scrolling world.
- **Tests (`tests/scroll-media.test.mjs`, `tests/scroll-world-engine.test.mjs`, `tests/doctor.test.mjs`):**
  - Unit and CLI tests for `scripts/scroll-media.mjs` (all 5 subcommands) using a fake `ffmpeg`/`ffprobe` fixture in `tests/fixtures/` so `node --test "tests/*.test.mjs"` passes on machines without `ffmpeg` installed.
  - Browser tests for `scripts/scroll-world-engine.js` using `tests/browser.mjs` verifying chapter progress mapping, storyboard mode, reduced-motion fallback, and mobile/desktop source selection.

### 6. Documentation, implementation hand-off, and design-memory updates

- **`skills/design/design-file.md`:** Clarify under `Motion` that complex depth/scroll techniques record their chapter/scene map, asset specs (aspect ratio, layer list or clip chain, or deferred storyboard/prompt spec), runtime parameters (lerp, GOP/encoding target), and reduced-motion fallback in `DESIGN.md`.
- **`skills/design/implementing.md`:** Add a short note under build requirements: if `DESIGN.md` specifies a deferred 3D scrolling world (or 2.5D/POM asset set) that was approved at storyboard stage, follow `scroll-world.md` (or `parallax-webgl.md`) for asset generation, `scroll-media.mjs` seam verification/encoding, and integrating `scripts/scroll-world-engine.js`—including passing that requirement into the Superpowers plan when Superpowers is installed.
- **`CLAUDE.md`:** Update the Layout list for the new skill reference files, `scripts/scroll-media.mjs`, and `scripts/scroll-world-engine.js`.
- **`README.md`:** Briefly mention the expanded depth/scroll capabilities and credit the inspiring open-source repositories (`oso95/scroll-world`, JudyZZ's Three.js Parallax skill, Three.js WebGPU/TSL POM patterns, and scrollytelling/parallax references) per `.claude/rules/skills.md`.

## What is left to the builder

- Exact CLI flag ergonomics, SSIM default threshold, error messages, and timeout values in `scripts/scroll-media.mjs` (within `.claude/rules/hooks.md`).
- Exact default CRF/bitrate/GOP presets in `encode` (balancing seek smoothness against the 100 MB hosted-preview cap).
- Exact public API shape of `scripts/scroll-world-engine.js` (keeping it zero-dependency and drop-in for both `design/<screen>.html` and framework projects).
- Exact prose phrasing of the three new reference files (matching Plumb's plain, colleague-to-colleague style in `.claude/rules/skills.md`).
- Designing the fake `ffmpeg`/`ffprobe` fixture for `tests/scroll-media.test.mjs`.
- Running the required end-to-end skill trials (in Claude Code and at least one other agent) and browser visual verification per `CLAUDE.md`'s "Done means".
