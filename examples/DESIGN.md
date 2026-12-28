<!-- plumb design file, format 1 -->
# Design

This file is about one page, `examples/plumb-showcase.html`. It is not the design of the plugin's own preview, nor of the
other pages in this folder, which are samples and stay as they were made.

## Purpose
The page shows people who use a coding agent what Plumb is, and what such an agent can build today when the design is
settled first. They come from the README or a shared link, fly through it once, and should leave knowing what Plumb does,
how to install it, and which tools made the page.

## Direction
**Follow the plumb line.** One brass bob on a string leads down through a single 3D world, and each stop shows one thing
Plumb does by being that thing.

- The world begins as an endless street of identical cards, which is the problem Plumb exists for: with the look left
  open, an agent designs the average. It ends at the one building in that city that was decided.
- The world is made of the page's own subject: cards, letters, contrast ratios, cut paper, a commented page. Nothing in it
  is scenery.
- It is a page to read as well. The words stand still at each stop, and the flight happens between them.

## Reference
- The page this one replaced (four flat chapters, 0.8.0). Kept: the brass bob, the colours, the typefaces and the
  chapters' subjects. Not kept: numbered labels, strips of specifications, a percentage counter.
- The paper peep show: cut sheets one behind the other, looked through from one end. Taken: the layered pit and the paper
  tunnel.

## Tokens
Names are the custom properties in the page. The world's own colours are in its script.

### Type
- `--font-display`: "Fraunces", Georgia, serif. Weight 400, line height 1.02, tracking -0.022em. Headings, and the names in
  the list of tools.
- `--font-sans`: "Plus Jakarta Sans", system-ui, sans-serif. Weights 400, 500 and 600, line height 1.55. Everything else.
- `--font-mono`: "IBM Plex Mono", ui-monospace, monospace. Commands only, 0.875rem.
- Sizes: `--step-0` 1rem (body), `--step-1` clamp(1.0625rem, 0.98rem + 0.35vw, 1.25rem) (first paragraph of a stop),
  `--step-4` clamp(2.5rem, 1.5rem + 3.9vw, 4.75rem) (h2), `--step-5` clamp(2.75rem, 1.5rem + 4.9vw, 5.75rem) (h1).
- One or two words of a heading are in italics and in the accent colour.
- The three sample projects have faces of their own: Barlow (bakery), Bricolage Grotesque and Newsreader (record shop,
  pottery studio). All six faces are under the SIL Open Font License, from Google Fonts.

### Colour
| Role | On paper (the way down) | On slate (from the paper tunnel on) |
| --- | --- | --- |
| Background | `--paper` #f4efe6 | `--slate` #0d1016 |
| Text | `--paper-ink` #12151c, 15.95:1 | `--slate-ink` #f4efe6, 16.63:1 |
| Muted text | `--paper-muted` #4b5260, 6.85:1 | `--slate-muted` #a6b0c3, 8.72:1 |
| Accent and focus | `--cobalt` #1f4fe0, 5.64:1 | `--brass-bright` #e3bb6f, 10.52:1 |

- Copy buttons: `--slate` on `--brass-bright`; #f0cd88 when pointed at.
- `--ground` is the colour of the layer the camera is in, set by the script. The veil behind the words is made of it.
- While the ground is between the two, muted text takes the text colour, and the accent becomes the text colour on light
  ground and #f6d79c on dark.
- The ratios above are for the plain grounds. Over the world, contrast is measured against the pixels really behind each
  word: at least 4.5:1 for body text and 3:1 for large text, at every stop.

### Space and layout
- `--gutter` clamp(1.25rem, 4.2vw, 4rem). Words are 35rem wide at most, paragraphs 33rem, the list of tools 68rem.
- Words stand on the left, those about the letters on the right, over a veil of `--ground` that fades towards the world.
- Upright windows (aspect ratio up to 7/5): the words stand at the bottom over a veil that fades upwards, and there is no
  depth line.
- Up to 760px wide: the messages of the comment stop take each other's place.
- Up to 560px high and wider than 7/5 (a phone held sideways): 0.9375rem body, 1.75rem h2, 2rem h1, words in one half, no
  depth line, the messages in one place.

### Shape and depth
- No radii and no shadows on the page's own parts; 2px on the focus outline only. Choices have a 1px border in the text
  colour, and the chosen one is filled with it.
- Depth belongs to the world: one sun with real shadows, light from the sky, a lamp at the building, and darkening where a
  block meets the ground.

### Motion
**The flight.** Scrolling moves a place `w` from 0 to 5.2, and everything in the world is a function of it, so scrolling
back undoes it exactly. It was chosen because the page tells of 3D worlds and should be one. Three.js 0.188 from jsDelivr is
the only library. There are no models, images or videos.

| Stop | `w` | What it shows |
| --- | --- | --- |
| The average (`#average`) | 0 to 0.14 | the street of identical cards |
| The question (`#question`) | 1 to 1.12 | the choice of a bakery, a record shop or a pottery studio; the letter in the ground |
| The letters (`#letters`) | 1.86 to 2.16 | the pit, with the contrast of ink and of paper painted on each wall |
| The paper (`#paper`) | 2.92 to 3.2 | the tunnel of cut paper |
| The comment (`#comment`) | 3.98 to 4.36 | the chosen project's page, changed after a reviewer's comment and the user's yes |
| The building (`#install`) | 5 to 5.2 | the one decided building, and how to install Plumb |

- The choice at the second stop decides the letter (B of Barlow, R of Bricolage Grotesque, P of Newsreader), the page and
  the building.
- The camera follows the scrolling with `1 - exp(-5.5 * dt)`. Pixel ratio is 1.75 at most, 1.6 on small screens, and less
  when frames come late.
- Between the light and the dark stops, the edge of the dark layer rises through the words, and they turn from ink to paper
  exactly where it has passed.
- Hover and state changes on the page take 140 to 260ms, ease.
- **Reduced motion:** the world stands still at each stop, the words never fade, and the page is 8.7 screens long instead
  of about 18.
- **No world** (no script, no WebGL, or Three.js missing for 12 seconds): the words close together on the page's own
  colours, and one sentence that says what is missing.
- A comment in Plumb's preview keeps the exact frame: the page answers `plumb:save` and `plumb:show`.

## Components
- **Choice:** a row of radio buttons drawn as bordered boxes, 500 weight. Pointed at: 14% of the text colour mixed into the
  ground. Focus: 2px outline in the accent, 3px away.
- **Command:** a number, the command in mono, and a copy button of at least 6.5rem by 2.75rem. One command to a button. The
  button says "Copied", or "Selected" when the browser does not allow copying.
- **Thread:** the name in 600 with the sentence in the display face below it. No bubbles, no pictures.
- **Depth line:** a hairline at the right with one mark for each stop and the height above or below ground beside the bob.
- **List of tools:** name on the left, what it did on the right, a hairline between. Plumb comes first and largest.

## Rules of use
Drawn from how the page was built. The user was not asked about them one by one.

- Cobalt is the accent on light ground and brass on dark. On the page itself they are for the italic words, focus and
  the copy button only.
- Nothing in the flight may appear, vanish or change colour from one frame to the next. Whatever comes or goes grows, sinks
  or blends, and does so as a function of `w`.
- A number the page states is computed, or read from the world, never written by hand. The contrast sentence quotes the
  walls beside it.
- The list of tools stays complete and true. Whoever changes the page with another tool or version adds it.
- A change is looked at on a wide window, an upright phone and one held sideways, and once each with reduced motion and
  without WebGL.

## Designs
- Showcase: `examples/plumb-showcase.html`, approved 2026-12-29. The recording and the poster in `docs/images/` are of this
  version and are made again when the look changes. A push to `main` that changes the page puts it live.

## Decisions
- 2026-12-29: the page is approved as it is (the user).
- 2026-12-28: every sudden change in the flight is smoothed: the letter, the changed row, the marker's shadow, the
  building's floors (proposed and accepted). How is Claude's call: the letter stands in the ground's colour until the ink
  has run over it from under the bob.
- 2026-12-28: the bars on the blocks stay raised in the whole final view (the user, in a comment).
- 2026-12-28: the first screen says what Plumb is, the commands are given for each agent and copied one at a time, and the
  page works without the world and is short with reduced motion (found by the design critic, accepted by the user).
- 2026-12-28: evening comes gradually on the way down, and all three letters hang from their upper opening (the user found
  both faults).
- 2026-12-28: the words turn colour where the dark layer passes them, not all at once (the user found the sudden change;
  the edge is Claude's call).
- 2026-12-28: the fall through the letter is slower and longer, and the opening flies low between the cards (proposed and
  accepted).
- 2026-12-28: the page names every tool it was made with, Plumb included (the user).
- 2026-12-28: a real 3D world to fly through replaces the flat layers (the user).
- 2026-12-28: everything is drawn by code, without a world generator or model files (Claude's call), so that the page shows
  what the agent itself can do and depends on no such service.
- 2026-12-28: bob, colours and typefaces of the page before are kept (Claude's call; the user was asked and did not say).
  This one is safe to revisit.
