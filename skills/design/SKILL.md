---
name: design
description: Use when the user asks to design, redesign or restyle an interface (a page, screen, site, app, dashboard or component), or says a UI looks generic, off or machine-made. Use before writing UI code whenever the look has not been decided yet.
---

# Designing an interface

Asked for an interface with the look left open, you produce the average of every interface you have seen. It is
competent and nobody chose it. This skill replaces that default with decisions: you work out with the user what the
screen is for, settle each design choice with them, show the result as a design they can react to, and write down
what was decided so later sessions follow it.

Nothing is built in the project's code until the user has approved a design.

## 1. Look first

Before your first message, read what exists: a `DESIGN.md` at the project root, stylesheets, theme or token files,
existing components, the framework in use. Never ask what the project already answers.

- A `DESIGN.md` exists: it is the design. Follow it, and ask only about what this screen adds to it.
- No `DESIGN.md`, but a consistent look in the code: that look is the starting point. Say what you found, and extend
  it unless the user wants a change.
- Nothing yet: everything below is open.

## 2. Purpose

Ask what the screen is for, who uses it and what they should be able to do there. Ask these as open questions, one at
a time, with no options attached, because options steer the answer and the purpose has to be the user's own. Skip any
the request or the project already answers. Two or three answers are usually enough; stop when you could explain to
someone else why this screen exists.

## 3. Decisions

Settle the design one decision at a time, in an order where each choice narrows the next:

1. **Direction**: the character of the whole thing, named in a few words and described concretely enough to picture.
2. **Reference**: something real the direction is tied to. Ask whether the user has a site, product, screenshot or
   brand they want it to sit near; if not, propose two or three and say what you would take from each.
3. **Type, colour, density and layout**, as far as this screen needs them.

Before you offer or choose a direction, write down for yourself the predictable version: the page anyone would
expect for this subject, with its palette, its type and its headline (for a bakery: warm cream, brown and rust, a
serif, a line about fresh bread). That page is the average this skill exists to avoid. None of your options is that
page, and a direction you choose yourself is not that page, unless the user asks for it. Look for the direction in
what is particular about this product: what it does differently, how its trade really presents itself, what its
users already know and use.

Put each decision to the user through the question dialog (`AskUserQuestion`) when it is available, otherwise in
plain text:

- Two to four options that differ in kind, not in shade. Three variations of one idea are one option.
- Each option says what the user would see and what it costs.
- Your recommendation comes first, marked as recommended, with the reason, and the reason comes from this project:
  its purpose, its users, what the code already has. If you would recommend the same thing to any project, you have
  not used what the user told you.
- The user can always answer in their own words. Take that answer as given.

**Typefaces are always one of these decisions**, never a silent default. Recommend two to four specific, named
typefaces or pairings that fit the direction, each with why it fits this project, where it comes from and its
licence (an open licence, or one the project already holds). Do not recommend the faces that come to mind first for
any project, such as Inter, Roboto, Open Sans, Poppins, Montserrat or a bare system stack: they are what gets used
when nobody chooses, and readers have learned to see that. They are right when the user asks for one, when the
project already uses one, or when the screen's job calls for exactly that face, and then you say which. If the user
names a typeface, use it; if it cannot be used (no licence, not available for the web), say so and offer the nearest
that can. Recommend only faces you are sure exist and can be loaded, and set the candidates in the design with the
project's real headline and body text, so the user chooses by seeing them.

Ask only what changes the design. Settle small things yourself and state each in a line the user can correct. Use the
user's vocabulary; if they say "clean", find out what they mean by showing choices, not by defining the word.

If the user wants to skip the questions, propose one complete direction in a single message with your reasons, build
it, and let them react to something real.

## 4. Build the design

Build it as a design artifact. Call the artifacts tools' `guide` with intent `design` and follow what it returns; it
names the template to start from, which differs per account. If no artifacts tools are available, say so in one line
and build the same design as a single self-contained HTML file in the project (`design/<screen>.html`) for the user to
open in a browser.

- Use realistic content: plausible names, numbers and copy, including an awkward case or two (the long name, the
  empty list, the error). A design judged with placeholder text is judged wrong.
- Declare the decided values once, as custom properties, and use only those. They become the design file.
- Show what matters for this screen: the states it has and how it holds up on a small screen.
- Contrast, visible focus, keyboard use and reduced motion are part of the design, not a later pass. Compute the
  contrast of every text colour on its background; do not estimate it. With Node available:
  `node "${CLAUDE_PLUGIN_ROOT}/scripts/contrast.mjs" <text> <background> [<text> <background> ...]`.

The decisions above settle the large things. The small ones (how a block of information is held, labelled and
separated) are where a design slides back to the average without anyone noticing, so they get their own pass:

1. Before building the parts, read `unchosen.md` and build them the way it describes.
2. When the draft exists, go through it element by element and make an inventory: every container (anything with
   its own background, border or shadow), every label, every divider, every dot, icon and ornament. Beside each,
   write in a few words what it does for the reader on this screen. Reading `unchosen.md` beforehand does not
   replace this; the habits come back while building, and only a written inventory catches them. Remove or rebuild
   every entry whose only answer is that it looks designed, then tell the user in two or three lines what the pass
   removed.
3. Look at the draft if you have any way to (a browser or screenshot tool) and fix what is off. If you have not
   seen it, say so; never describe a look you have not seen.
4. Whenever a subagent tool is available, give the draft to the `plumb:design-critic` agent once, with the purpose,
   the decisions and the path of the design or its screenshots. It has not sat through the conversation, so it sees
   what you no longer can. Fix what it finds that matters, and tell the user in a line what the review changed.

Give the user the link or the file path and ask them to look.

## 5. Take their input

The user reacts in the conversation or by commenting on the artifact; when they say they have commented, read the
comments with the artifacts tools. Revise, say in a line or two what changed, and ask again. Repeat until they approve.

Treat a preference ("warmer", "less dense") as input. Treat a dislike of something you recommended or chose as a
fault of this skill: read `reporting-a-fault.md` and follow it. "This still looks machine-made" is always the second
kind: find which parts nobody chose, using `unchosen.md`, and rebuild those from the purpose.

## 6. Record

When the user approves, write `DESIGN.md` at the project root, in the format in `design-file.md`. If a `DESIGN.md`
already exists, update it and keep what is still true; never overwrite one this skill did not write without asking.

## 7. Offer to build it

Ask the user whether they want it implemented in the project now. It is their decision, and "not now" is a fine
answer: the design file and the design are a complete result. If they say yes, read `implementing.md` and follow it.

## What this skill never does

- It has no house style: no favourite typeface, palette or layout. Two projects that come through it should look
  like themselves, not like each other.
- It does not discourage a pattern for being common, only for what it does to the person using the screen.
- It does not restyle parts of the project the user did not ask about.
