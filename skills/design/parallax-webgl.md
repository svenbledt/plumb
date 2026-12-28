# 2.5D and shader parallax

Last reviewed: 2026-12-28. Read this only when the settled direction calls for layered 2.5D artwork depth or
shader-level surface relief (parallax occlusion mapping).

Both techniques sit between plain CSS parallax and a full 3D model or video world. Check the project's browser and
device targets before recommending either: both spend GPU budget on phones and require purpose-made artwork or
material maps.

## Layered 2.5D WebGL scenes (transparent PNGs)

Use this when the direction centres on illustrated scenes, editorial artwork, or product compositions built from
separated foreground, midground, and background planes.

- **Plane stacking and frustum fit.** Place each transparent PNG (or rasterized SVG) layer on its own Three.js
  `PlaneGeometry` ordered along Z. Scale each plane to its Z distance from the perspective camera with a small overscan
  margin so pointer or scroll movement never exposes the canvas edge.
- **Colour management.** Set `texture.colorSpace = THREE.SRGBColorSpace` on every colour texture and configure the
  renderer's output colour space properly. Without this, PNG artwork renders washed out and flat.
- **Smooth pointer and scroll motion.** Drive subtle camera or layer offsets from both pointer position and scroll
  progress, smoothed every frame with linear interpolation (`lerp`) rather than jumping directly to raw input. Keep
  foreground travel larger than background travel.
- **Touch, keyboard, and reduced motion.** Pointer parallax does nothing on touch screens: fall back to gentle
  scroll-driven depth (or calm static framing) on touch devices, keep all interactive controls keyboard-accessible, and
  hold a composed static frame under `prefers-reduced-motion: reduce`.
- **Asset capability check.** This technique requires clean alpha-transparent cutout layers, not flat rectangular
  images. Check what image generation or background-removal tools/MCPs are available in the session. If none are
  present—or the available tool cannot produce clean alpha cutouts—tell the user plainly, look up current recommended
  generators or MCPs (or mark suggestions as from memory when offline), and offer 2–3 concrete options with trade-offs
  and a recommendation.

## Shader-level surface depth (Parallax Occlusion Mapping)

Use this when the direction rests on tactile material relief—stone, embossed paper, brushed metal, woven texture, or
architectural surfaces—where real self-occlusion and micro-shadows matter without heavy mesh geometry.

- **WebGPU and TSL architecture.** Look up the current Three.js WebGPU and TSL (`three/webgpu`, `three/tsl`) APIs
  before writing code, as imports and node names evolve quickly. The core fragment pipeline:
  1. Transform view and light directions into tangent space aligned with the surface UVs.
  2. Ray-march through the grayscale height map (`heightMap.r`), scaling step count dynamically by view angle (fewer
     steps head-on, more at grazing angles, typically 16–32).
  3. Refine the hit point with linear interpolation or a short binary search (~4–6 steps) to eliminate visible
     layer stepping.
  4. Fire a short secondary ray toward the tangent-space light direction for soft self-shadowing, and multiply the
     result into the material's lighting.
  5. Clip or discard UVs that drift outside `[0, 1]` at silhouettes, and handle texture gradients/mipmaps carefully so
     displaced sampling does not shimmer in motion.
- **Fallbacks are mandatory.** Check WebGPU availability at runtime. Fall back to a standard WebGL normal-mapped
  material when WebGPU is unsupported, and to a crisp static material image under `prefers-reduced-motion: reduce` or
  low-power mobile constraints.
- **Asset capability check.** POM requires aligned albedo, grayscale height/depth, and normal maps. If the user does
  not have them and the session lacks a suitable texture/depth-map generator, tell them what is needed, look up
  current map-generation tools or MCPs (or mark as from memory when offline), and offer concrete choices with a
  recommendation.

## Verification

- Answer the preview's `plumb:save` and `plumb:show` events with the smoothed camera and pointer values, as `preview.md`
  describes under "A design that draws its own frames". Without it, a comment on this scene reopens at the right scroll
  position and with the wrong picture.
- Preview in `design/<screen>.html` with realistic content layered over the scene and computed contrast on every text
  role. Check desktop and phone widths, verify the static fallback, and state plainly if GPU motion was not observed
  live.
