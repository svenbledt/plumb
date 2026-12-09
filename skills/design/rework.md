# Reworking a look that exists

Read this when the project already has a consistent look and the user wants it improved: "more professional",
"cleaner", "less sloppy", "it looks machine-made", "polish it". This is a different job from designing something
new, and the questions for a new design are the wrong ones here. The purpose, the typefaces and the character are
mostly settled, and the owner is attached to parts of what exists. The usual failure is to treat the request as a
blank page: to replace a card with a table, or to strip an effect as decoration, when the user liked the thing and
disliked only how it was carried out.

So a rework starts from what is there, in this order, and skips the direction, reference and typeface decisions
unless the user says the look itself should change.

The purpose still has to be known. If the request and the project do not tell you who uses the screen and what
they do there, ask that first, as the main skill's purpose step does, and skip only what is already answered.

## 1. Find what the interface is known by

Read the code and the running screens, and list the five to eight most distinctive things the current interface
does: an effect, a card shape, a backdrop, a motion, a signature component, a colour used in a particular way. One
line each, in the user's vocabulary where you know it.

## 2. Ask what stays

Before you propose anything:

- Ask which of those they want to keep as they are, with a multi-select question (the dialog when it is available,
  a numbered list otherwise). Add that they can name others.
- Then ask openly which one thing bothers them most.

Everything they keep is theirs. It is a constraint that outranks `unchosen.md`, the techniques guidance and your
own taste: the rebuild keeps the element where it is and as it is, and improves only how it is carried out. A kept
card stays a card; a kept backdrop stays behind what it was behind.

## 3. Turn a vague complaint into a list

A word like "sloppy", "unprofessional" or "AI-looking" cannot be settled by asking what it means. Show evidence:

- Search the code for the habits in `unchosen.md` and count them: very small text sizes, uppercase tracked labels,
  an icon tile in every card, entrance animation on everything, stacked overlays and gradients, a monospace face
  used for decoration, containers inside containers. Search in the terms the stack uses (utility classes, style
  props, animation components).
- Take two or three screenshots of the worst places.
- Show the counts and the pictures and ask "is this what you mean?", as a list they can tick. Add anything they
  name.

When you have to choose for the user, because they said to or cannot answer, the same evidence goes into your
report: the counts, what you took them to mean, and what you assumed they want to keep.

What they tick is the work. Say before you build what you will change and, above all, what you would remove, in
one question, so nothing they wanted disappears in a version they then have to reject.

## 4. Choose the screens

A design language is not proved on an easy page. Unless the user names a screen, start with the densest
representative one, and plan a second of a different kind (a list beside a data view, a form beside a dashboard)
before you call the language settled. Say this as the plan; do not leave it to chance.

## 5. Build from the project's real values

Take colours, spacing, radii and type from the project's token file, not from memory of it:
`node "<scripts>/tokens.mjs" <css file> [...]` (`<scripts>` as `SKILL.md` gives it) prints its custom properties. Put them into the
design unchanged, add any new ones below a marked line, and list the additions for the user. `DESIGN.md` then
records real values only.

Then continue with the main skill from building: the look, the review and the asking are the same. The work is
what was agreed in part 3 and nothing else. The main skill's inventory pass applies to the parts you build new; an
existing element the user neither kept nor ticked is left as it is, and if you think it should change, say so and
ask.

## 6. Existing words

New copy rules (sentence case, shorter labels) collide with strings the product already has. List the existing
strings on the screen that break a rule you are introducing, and ask whether they change, before the design shows
them changed.
