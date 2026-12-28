# Techniques

Last reviewed: 2026-12-28. Read this once the direction is settled, before offering the user what the design can do
beyond static layout: motion, depth, texture, interaction.

A direction says what a design is like. A technique is how it gets there on screen. Offered well, one or two of
these are what make a page feel made for its subject. Offered as a menu of effects, they are the fastest way back to
the generic page with a glow behind the hero. So:

- **Start from the direction, not the list.** Ask what the direction needs to be felt (a paper texture, a sense of
  depth, a timetable that ticks) and find the technique for that. Never add an effect because it is available.
- **Offer two to four, with a recommendation, and always "none".** A still, well-set page is a real option and
  often the right one. Say for each what the visitor would notice and what it costs.
- **One strong idea beats five small ones.** A page with parallax, noise, a cursor trail and animated type has no
  idea at all.
- **Count the cost out loud**: weight and frame rate on a mid-range phone, battery, motion sensitivity, and how the
  page reads with the effect switched off. Every moving technique needs a `prefers-reduced-motion` version, and the
  content must be complete without it.
- **Fit the stack** (see `stack.md`): prefer what the platform or the project's existing libraries already do
  before adding a dependency.

## Look it up before you recommend it

This page names kinds of technique and the web platform features behind them. It goes out of date, and so does
your memory. Before you recommend a specific library, API or browser feature:

- Use a documentation or search tool if the session has one, and check three things: that it exists under that
  name today, that the browsers the project supports have it, and what its current recommended usage is.
- If you cannot look it up, say that the suggestion comes from memory and may be dated, and prefer the plain
  platform version.
- If you find that something here is wrong or superseded, tell the user in a line, and suggest they report it to
  Plumb (see `reporting-a-fault.md`), so this page gets corrected.

## The kinds

For each: what the visitor gets, when it fits, what it costs, and where to start.

**Texture and generative surfaces.** Grain, paper, noise fields, flowing gradients, generated patterns. They give a
flat surface material and make a brand colour feel less like a fill. Gradient noise (Perlin, simplex) is the usual
source: static through an SVG turbulence filter or a small tiled image, animated through a canvas or a shader. Fits
directions with a material (print, craft, atmosphere). Costs: animated full-screen noise is expensive on phones;
static grain is nearly free. Grain over text lowers contrast, so keep it behind.

**Depth and scroll.** Rate-differential parallax layers, sticky scenes, scrollytelling narratives (scroll-paced
charts, maps or camera states), and continuous scroll-scrubbed 3D worlds. They give a long page a sense of space and
pace, or turn scrolling into part of an explanation. Fits storytelling pages, data narratives, and products with
something to show in stages or as a place. Costs: easy to overdo, disorienting for some people, and scroll effects
that fight the scrollbar feel broken. Choose the lightest tier that serves the direction, and read its guide only
when that tier is on the table:

- Rate-differential parallax, sticky scenes, or scrollytelling data narratives: read `depth-and-scroll.md`.
- Layered 2.5D transparent-PNG WebGL scenes or shader-level surface relief (parallax occlusion mapping): read
  `parallax-webgl.md`.
- Continuous scroll-scrubbed 3D camera flights through pre-rendered scenes: read `scroll-world.md`.

**Transitions between states and pages.** An element that moves from a list into its detail view, pages that
cross-fade or slide with shared elements, panels that open from where they were triggered. They keep the user
oriented. Fits apps and multi-page sites with a clear hierarchy. Costs: little when done with the platform's view
transitions; check support and what the framework's router offers.

**Motion in components.** Entrances that stagger, hover and press feedback, spring physics, numbers that count,
charts that draw. Small, frequent, and the difference between a UI that feels alive and one that feels inert. Fits
almost every interactive product, in small doses. Costs: mostly restraint. Keep durations short, move few
properties (transform and opacity), and never delay the user.

**Type as the effect.** Variable fonts whose weight or width responds to scroll, hover or data; fluid type that
scales with the viewport; large kinetic headlines; text set on a path or masked over an image. Fits directions led
by typography, where an image would be weaker than the words. Costs: variable fonts need the right file and a
fallback; moving text is hard to read, so animate it into place and let it rest.

**Pointer and touch.** Elements that respond to the cursor (tilt, magnetism, a light that follows), drag
interactions, gesture-driven carousels. They reward exploration. Fits portfolios, product showcases and playful
brands. Costs: nothing happens on touch screens unless a touch version is designed too, and keyboard users need
the same result another way.

**Three dimensions.** A rotatable product, a layered 2.5D scene behind the hero, depth-shaded or parallax-occluded
materials, or a pre-rendered 3D scrolling world. Fits when the product is an object, a material, or a place. Costs:
the highest of anything here in weight, battery, asset effort and GPU load; always needs a static fallback image, a
loading state, and a `prefers-reduced-motion` version. For layered 2.5D WebGL scenes and WebGPU/TSL parallax
occlusion mapping, read `parallax-webgl.md`; for pre-rendered scroll-scrubbed 3D worlds, read `scroll-world.md`.

**Colour and theme.** Light and dark themes that are both designed, palettes defined in a perceptual colour space
so tints stay even, colours mixed in CSS from a few tokens, themes that follow content (an album, a product
photo). Fits any product; it is infrastructure more than effect. Costs: every text role needs its contrast
computed again in every theme.

**Layout that adapts.** Components that respond to the space they are given and not only the viewport, grids whose
children align across cards, fluid spacing. Invisible when it works. Fits everything with reusable components.
Costs: check support for the newer layout features in the browsers the project targets.

**Image and media treatment.** Masks and clip paths, blend modes, duotones, video as texture, images that reveal
on scroll. Fits directions built on photography. Costs: media weight; always size and compress, lazy-load what starts off screen (never the main image the page opens on), and
never autoplay sound.

## After choosing

A technique that computes its own frames (a canvas, WebGL, motion smoothed by a script) also reports what the frame
depends on, so that a comment can bring that frame back: `preview.md`, "A design that draws its own frames".

Build the chosen technique into the design so the user sees it working, and look at it running if you have a
browser tool; a still screenshot cannot show motion, so say that the motion itself is unseen when it is.

Keep its details for the close. `DESIGN.md` is written only when the user is happy, and the technique then goes
under Motion or Components: what it is, where it is used, its duration and easing or its parameters, the
reduced-motion version, and the reason it was chosen.
