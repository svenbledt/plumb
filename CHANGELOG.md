# Changelog

Releases follow semantic versioning; `.claude/rules/releases.md` says what counts as patch, minor and major.

## 0.1.0 - 2026-12-08

First release. Early: every trial so far was unattended, so the design conversation itself is untested.

- `plumb:design` skill: reads the project, asks what the screen is for, puts each design decision to the user with
  a recommendation, builds the design as a Claude Design artifact or a local HTML file, revises on input, records
  the result in `DESIGN.md` and offers to implement it.
- `plumb:design-critic` agent: reviews a draft before the user sees it.
- Session start hook: a project with `DESIGN.md` starts each session with a note to read it.
- Colour drift hook: after an edit to a stylesheet, HTML or component file, names colours the edit added that the
  design file lacks. It runs only when `DESIGN.md` carries Plumb's format marker, and reads hex, `rgb()`, `hsl()` and
  keyword colours, not newer notations such as `oklch()`.
- `scripts/contrast.mjs`: contrast ratios for text colours on their backgrounds.
