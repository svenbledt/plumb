---
paths:
  - "skills/**"
  - "commands/**"
---

# Writing skills

## Shape
- One skill per folder: `skills/<name>/SKILL.md`. The folder name is the skill's name, lower case with hyphens.
- Frontmatter holds `name` and `description`. The description says when to use the skill, in the words a user would
  use ("designing a page", "the UI looks generic"), because it is all the model reads when deciding to load it. It
  does not summarise the steps.
- `SKILL.md` holds what every run needs. Material only some runs need (a checklist for one kind of screen, a long
  example) goes in a file beside it, named for its content and pointed to from `SKILL.md` with when to read it.
- Refer to files inside the plugin by relative path from the skill's folder. Nothing in a skill names a path on the
  author's machine.

## Writing
- Write to the model as to a capable colleague: what to do, and why. A rule with its reason is followed in cases the
  rule did not foresee; a bare order is not.
- Plain statements. No capitals for emphasis, no "you must always", no threats. If a step is skipped in testing, find
  out why and fix the wording; do not raise the volume.
- State what to do, not only what to avoid. A list of banned looks produces the next most common look.
- Where the skill talks to the user, it uses the user's words, asks one thing at a time, and asks only what changes
  the design. Process terms from the skill never reach the user.
- The conversation is interactive (owner decision, 2026-12-08). A design decision with nameable choices is put to the
  user through the question dialog (`AskUserQuestion`), not as a wall of prose: two to four concrete options, each
  with what it gives and what it costs, the recommended one first and marked, with the reason for it. The user can
  always answer in their own words. Where the dialog is not available, the same choices are asked in plain text.
- A recommendation is specific to this project: it follows from what the user said and what the codebase shows. A
  skill never offers a choice with no recommendation, and never recommends the same thing to everyone.
- Open questions stay open. What the screen is for and who uses it are asked without options, because options steer
  the answer; choices come once the purpose is known.
- A skill says where it stops and what comes next.
- Keep it as short as it can be and still work. Every line is read on every run.

## Sources
- The plugin's text is its own. Articles, other plugins and prompt collections are read for facts and ideas; their
  wording is never copied. Credit a source that shaped a skill in `README.md`.
- No trademarked product, brand or typeface is held up as the look to copy. Name a brand only as an example a user
  might bring as a reference.

## Testing
- A new or changed skill is run before it is called done (`CLAUDE.md`, "Done means"). Try it with a vague request, a
  detailed one, and one where the user wants to skip the conversation.
