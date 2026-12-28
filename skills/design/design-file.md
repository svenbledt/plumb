# The design file

Read this when writing or updating `DESIGN.md`.

`DESIGN.md` lives at the project root. It is the project's design memory: a later session reads it before touching
any interface, so it must stand on its own, without the conversation that produced it. Write values, not adjectives.
"Clean and modern" tells the next session nothing; `--space-4: 16px` does.

## Format

Keep the first line exactly as below; it marks the format so later versions can read older files.

```markdown
<!-- plumb design file, format 1 -->
# Design

## Purpose
What the product or screen is for, who uses it, and what they come to do. Two to four sentences.

## Direction
The name of the direction and a short description of its character. Then the reasons it was chosen, each tied to
the purpose.

## Reference
What the design sits near, and what is taken from it (and what is not).

## Tokens
### Type
Families with fallbacks, the size scale, weights, line heights, and which step is used for what.
### Colour
Roles, not swatches: background, surface, text, muted text, border, accent, danger, focus. Each with its value, for
every theme the project has, and the contrast ratio of each text role on its background.
### Space and layout
The spacing scale, content widths, the grid, breakpoints.
### Shape and depth
Radii, border widths, shadows or other elevation.
### Motion
Durations, easings, what moves and what does not, and the reduced-motion behaviour. Each chosen technique (a
texture, a scroll effect, a transition): where it is used, its parameters, and why it was chosen. For complex depth
techniques (scrollytelling, 2.5D/POM parallax, or 3D scrolling worlds), also record the chapter or scene map, asset
specs (aspect ratios, layer list, clip chain, or deferred storyboard and prompt spec), runtime parameters (lerp,
encoding/GOP target), and the reduced-motion fallback.

## Components
The patterns decided so far (buttons, inputs, cards, navigation, tables): what each looks like in terms of the
tokens, with its states.

## Rules of use
The handful of rules that keep the design itself: what the accent is reserved for, how many type sizes a screen may
use, how density changes between screens.

## Designs
Each approved design: the screen's name, the path of its file, and the date.

## Decisions
A dated line per decision that was not obvious, with its reason. Newest first.
```

## Rules

- Leave out a section that has nothing decided yet. Do not fill it with defaults nobody chose.
- Token names match the custom properties in the design and, where the project has them, in its code.
- Record a decision the user made as theirs and a call you made as yours ("chosen by the user", "proposed and
  accepted"), so a later session knows what is safe to revisit.
- When updating, change the value and add a Decisions line. Do not leave the old value beside the new one.
- A design is recorded by its file's path, never by a preview or share link: both stop working once the preview has ended.
- Nothing private goes in beyond what the project already holds: no account names, credentials or personal data.
