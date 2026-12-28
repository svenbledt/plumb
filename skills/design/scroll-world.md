# 3D scrolling worlds

Last reviewed: 2026-12-28. Read this only when the settled direction calls for a continuous, cut-free scroll-scrubbed
3D camera flight through pre-rendered scenes.

In a 3D scrolling world, scrolling directly drives the playhead of a seamless chain of pre-rendered video clips rather
than rendering a live 3D engine. It delivers cinematic depth with predictable frame rates, but it has real costs:
media weight, clip generation effort, and strict seam discipline.

## 1. Storyboard and scene architecture

Before generating any media, settle the narrative arc with the user:

- Plan **3 to 6 chapters** tied to the product or brand story. For each chapter, define:
  - Its establishing still (subject, lighting, camera position, palette matching the settled direction).
  - Its dive/camera motion (how the camera moves into or through the scene).
  - Its copy beat (headline, short body text, and where it sits cleanly over low-detail regions with computed contrast).
- **Mobile aspect ratio.** Decide up front whether mobile gets a dedicated native **9:16 portrait chain** (recommended
  for mobile-heavy audiences) or a composed still-chapter fallback. Do not silently center-crop a 16:9 fly-through
  without showing the user what gets cut off.

## 2. The 3-piece chain and the seam rule

A cut-free scroll flight is built from three linked asset types:

1. **Stills:** Establishing keyframe images for each scene.
2. **Dives:** Video clips moving the camera into or through each scene from its establishing still.
3. **Connectors:** Transition clips bridging the exact ending frame of clip N to the exact starting frame of clip N+1.

**The seam rule:** Never prompt a connector clip from text alone or from a still that differs from the actual video
output. Extract the real boundary frames from the rendered clips with Plumb's media helper:

```
node "<scripts>/scroll-media.mjs" frame <clipN.mp4> --at last --out <seam-N-end.png>
node "<scripts>/scroll-media.mjs" frame <clipN+1.mp4> --at first --out <seam-N+1-start.png>
```

Pass both PNGs as locked start and end frames to the video generator, then verify seam continuity before accepting
the connector:

```
node "<scripts>/scroll-media.mjs" verify-seam <clipN.mp4> <connector.mp4> --out-dir <seam-check/>
node "<scripts>/scroll-media.mjs" verify-seam <connector.mp4> <clipN+1.mp4> --out-dir <seam-check/>
```

If `verify-seam` fails (SSIM below threshold), inspect the saved boundary PNGs and regenerate or trim before moving on.

## 3. Asset generation and capability check

Plumb stays backend-agnostic so users are not locked into one vendor. Before generating assets:

1. **Check what the session already has:** Look for image and video generation tools or MCP servers already connected.
2. **Check against hard requirements:**
   - Stills need consistent art direction and exact aspect ratios (16:9 desktop, optionally 9:16 mobile).
   - Connectors **require image-to-video with both start-frame and end-frame conditioning** (first+last keyframe lock).
     Plain text-to-video or start-frame-only models cannot satisfy the seam rule cleanly.
3. **When tools are missing or insufficient:** Tell the user plainly what capability is missing and why their current
   tool would fall short. Look up current recommended image/video generators and MCP servers (using your search or
   documentation tool; mark suggestions as from memory if offline). Present 2–3 concrete options with trade-offs
   (start+end frame support, quality, cost, MCP vs. browser workflow) and a recommendation. Let the user either connect
   one or generate the clips in their browser using your exact prompts and extracted boundary PNGs, then drop the raw
   clips into a working folder for Plumb to process.

## 4. Two-stage workflow (storyboard first, then real clips)

Video generation costs time and credits, so never generate clips before the user has approved the pacing and copy:

1. **Stage 1 — Interactive storyboard preview.** Build `design/<screen>.html` using Plumb's portable runtime
   (`<scripts>/scroll-world-engine.js`, copied into `design/` or inlined) in `mode: "storyboard"`. Use chapter stills
   or procedural canvas scenes driven by the exact same chapter config so the user can scroll through the real timing,
   typography, contrast, and copy beats in Plumb's preview.
2. **Stage 2 — Real clips (now or at implementation).** Once the user approves the storyboarded preview, ask whether
   they want to generate and process the real clips now (switching the preview to `mode: "video"` and verifying the
   finished fly-through before closing `DESIGN.md`) or close now with the approved storyboard and prompt specification
   recorded in `DESIGN.md` and run clip generation/encoding later during implementation (`implementing.md`).

## 5. Processing clips and previewing

Local clip inspection, seam verification, and encoding use `<scripts>/scroll-media.mjs`, which needs `ffmpeg` and
`ffprobe` on `PATH`. If either is missing, use Plumb's setup skill (`../setup/SKILL.md`) to install `ffmpeg` with the
user first.

For each approved clip in the chain:

```
node "<scripts>/scroll-media.mjs" probe <raw.mp4>
node "<scripts>/scroll-media.mjs" encode <raw.mp4> --out <design/media/scene-1.mp4> --width 1280 --gop 1
node "<scripts>/scroll-media.mjs" poster <raw.mp4> --out <design/media/scene-1.webp>
```

- Dense keyframes (`--gop 1`, or a short GOP like `2`–`4` if file size is tight) and `+faststart` are essential so
  bidirectional scroll scrubbing stays instant.
- Use `createScrollWorld` from `<scripts>/scroll-world-engine.js` in `mode: "video"`. It preloads active and upcoming
  clips as `Blob` URLs for stutter-free seeking, switches to `mobileSrc` on narrow viewports (falling back cleanly to
  `src` when omitted), and drops back to still `poster` chapters under `prefers-reduced-motion: reduce`.
- **Hosted preview size budget:** Plumb's Cloudflare hosted preview caps a release at 100 MB. Keep encoded preview clips
  well under that total if the user plans to host the preview, or recommend previewing locally / through the tunnel.
- **Verification:** Check desktop and phone widths, verify the `prefers-reduced-motion: reduce` still-chapter view,
  and scroll through every seam with a browser tool when available (otherwise state plainly that live scrubbing was not
  observed).
