---
paths:
  - "skills/**"
---

# Design guidance

What the design advice inside a skill must hold to. This is about the plugin's content, not this repository's code.

- **Purpose first.** Every design choice the plugin leads to follows from what the screen is for and who uses it. A
  skill never proposes a look before it knows those.
- **One direction, chosen.** The user ends with one named direction and the reasons for it, not a blend of several.
  Where options are shown, they differ in kind, not in accent colour.
- **Grounded in a reference.** A direction is tied to something real the user supplied or approved: a site, a
  screenshot, a brand, an existing codebase. Where the project already has a design, the plugin extends it and says
  so; it does not restyle what works.
- **Decisions are written down as values.** Type scale, spacing scale, colour roles, radii, elevation, motion: stated
  as tokens in the project's design file, so the next session reads them instead of guessing. Prose such as "clean and
  modern" is not a decision.
- **No house style.** The plugin has no favourite typeface, palette or layout. Advice that would make every project
  using it look alike is a defect, the same defect it exists to remove. Examples in a skill vary, and are marked as
  examples.
- **Typefaces are recommended, per project** (owner decision, 2026-12-08). A skill puts two to four named typefaces
  that fit the direction to the user, with reasons, source and licence, and takes the user's own wish over all of
  them. It ships no fixed list to pick from. The faces an agent reaches for first are not recommended, because they
  read as nobody having chosen; they are used when the user asks or the project already has them.
- **The small parts are designed too.** Containers, labels, dividers and status marks are where a design slides back
  to the average (found in the first trial, 2026-12-08: a card with an accent bar, stacked capital labels and a status
  dot). A skill makes each part answer what it is for, and takes its form from the subject, not from a kit. A habit
  is listed with what it costs the reader and what to do instead, never as a bare ban.
- **Current practice, offered with judgement** (owner decision, 2026-12-08). A skill offers what the web can do now
  (generative texture, scroll-driven depth, view transitions, motion, variable type) and components that fit the
  project's stack, and guides the choice of a stack in a new project. Each is offered for what it does for this
  direction, with its cost and a "none" beside it, never as a menu of effects.
- **Dated knowledge is marked and checked.** `techniques.md` and `stack.md` carry a "Last reviewed" date and name
  kinds of technique and platform features, not library versions or API details, which a skill looks up at the time
  it recommends them. Both files are reviewed at least once a month (`releases.md`).
- **Reasons, not fashion.** A pattern is discouraged because of what it does to the reader (hides hierarchy, lowers
  contrast, adds decoration with no meaning), not because it is common this year. Advice should still be right in
  three years.
- **Function is not optional.** Contrast, focus states, keyboard use, text scaling, reduced motion and small screens
  are part of the design, checked like the rest, never a later pass.
- **Real content.** Designs are built and judged with realistic text and data, including the awkward cases: the long
  name, the empty list, the error.
- **Checked by looking.** A skill that produces UI ends by rendering it and comparing it with the design file and the
  reference. Where no browser tool is available it says so plainly and tells the user what to check; it never reports
  a look it has not seen.
