# Changelog

Releases follow semantic versioning; `.claude/rules/releases.md` says what counts as patch, minor and major.

## 0.2.0 - 2026-12-09

- After building, the skill looks at the rendered design at desktop and phone width and fixes what it sees, then
  keeps asking what to change until the user is happy. `scripts/screenshot.mjs` takes the pictures.
- Techniques and stack: the skill offers current techniques (generative texture, scroll-driven depth, transitions,
  motion, variable type) that fit the direction and the project's stack, looks libraries and browser features up
  before recommending them (or says a suggestion is from memory when nothing can look it up), and guides the choice of a stack in a new project.
- `plumb:setup` skill: checks what Plumb uses (Node, a browser, a browser tool, the artifacts connection, a
  documentation or search tool, Superpowers, the GitHub CLI) and installs what is missing together with the user.
- `scripts/screenshot.mjs` shows a width under 500 pixels at its true width, and `scripts/doctor.mjs` reports which
  programs are present.
- A monthly issue asks for `techniques.md` and `stack.md` to be reviewed.

## 0.1.0 - 2026-12-08

First release. Early: every trial so far was unattended, so the design conversation itself is untested.

- `plumb:design` skill: reads the project, asks what the screen is for, puts each design decision to the user with
  a recommendation, builds the design as a Claude Design artifact or a local HTML file, records the result in
  `DESIGN.md` and can implement it on request.
- `plumb:design-critic` agent: reviews a draft before the user sees it.
- Session start hook: a project with `DESIGN.md` starts each session with a note to read it.
- Colour drift hook: after an edit to a stylesheet, HTML or component file, names colours the edit added that the
  design file lacks. It runs only when `DESIGN.md` carries Plumb's format marker, and reads hex, `rgb()`, `hsl()` and
  keyword colours, not newer notations such as `oklch()`.
- `scripts/contrast.mjs`: contrast ratios for text colours on their backgrounds.
