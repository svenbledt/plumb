# Depth and scroll

Last reviewed: 2026-12-28. Read this only when the settled direction calls for rate-differential parallax, sticky
scenes, or scrollytelling data narratives.

Scroll motion works when scrolling reveals something the reader would otherwise miss: spatial separation, a sequence
of states, or how a dataset changes step by step. It fails when it delays reading or fights the scrollbar.

## Rate-differential parallax and sticky scenes

- **Start with the platform.** Prefer CSS scroll-driven animations (`animation-timeline: scroll()` and `view()`) when
  the project's browser targets support them; look up current support before committing. Where support is missing, use
  `IntersectionObserver` for one-shot reveals and `requestAnimationFrame` reading scroll position for continuous
  parallax. Try these before adding a scroll library.
- **Move compositor properties only.** Animate `transform` and `opacity`. Never animate `top`, `height`, `margin`, or
  layout-triggering filters on scroll.
- **Keep speed ratios restrained.** Background layers move slower than reading speed; foreground accents move slightly
  faster. Keep total travel modest so text stays easy to track and elements never collide at awkward viewport heights.
- **Never scrolljack.** Do not hijack, smooth-override, or trap native wheel, trackpad, or touch scrolling. Preserve
  the browser's own inertia and scrollbar honesty.

## Scrollytelling and data narratives

When the subject is an explanation, a report, a map, or a multi-step argument, scroll should drive the visual evidence
rather than decorative hero art.

- **One sticky stage, scrolling steps.** Pin the chart, map, diagram, or 3D camera viewport in a sticky container while
  short narrative steps scroll beside or over it (Hook, Context, Progression, Insight, Resolution).
- **Every stop stands on its own.** If a reader stops scrolling at any step, the stage must hold a complete, legible
  state: clear labels, highlighted series or region, and readable contrast. Never leave a half-drawn chart or unlabeled
  camera transition as a resting state.
- **Progressive disclosure.** Introduce one layer of data per step: highlight a series, shift an annotation callout,
  interpolate chart marks smoothly, or move a map camera (`flyTo`, pitch, bearing) to the region the current paragraph
  discusses. Look up the current library API (`d3`, `MapLibre`/`Mapbox`, or the project's charting stack) before
  recommending one.
- **Mobile collapse.** Side-by-side sticky layouts break on narrow screens. On phones, pin a compact stage at the top
  with generous clearance or place static step visuals inline above each paragraph so text never covers the data.

## Reduced motion and verification

- Under `prefers-reduced-motion: reduce`, turn off continuous parallax travel and camera flights; swap to static
  layered framing or crisp cross-fades between narrative steps so all information remains intact.
- Check both desktop and phone widths in the preview, and scroll through every step if a browser tool is available.
  If you only have still screenshots, say plainly that the scroll motion itself was not seen.
