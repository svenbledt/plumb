---
name: design
description: Use when the user asks to design, redesign or restyle an interface (a page, screen, site, app, dashboard or component), or says a UI looks generic, off or machine-made. Use when someone has commented on or left feedback on a design. Use before writing UI code whenever the look has not been decided yet.
---

# Designing an interface

Asked for an interface with the look left open, you produce the average of every interface you have seen. It is
competent and nobody chose it. This skill replaces that default with decisions: you work out with the user what the
screen is for, settle each design choice with them, show the result as a design they can react to, and write down
what was decided so later sessions follow it.

Nothing is built in the project's code until the user is happy with a design, and then only if they ask.

## Before you start

The first time this skill runs in a project, and whenever a step below cannot do its job because a program or a
connection is missing, use Plumb's setup skill: `plumb:setup` in Claude Code, `setup` in other agents, and
`../setup/SKILL.md` from this folder if your session lists neither. It checks what is there and installs what is missing together
with the user. Do not carry on silently without something, and do not hand the user an error to solve alone.

Plumb runs in more than one coding agent, so this skill names what a step needs and not one product's tool for
it: use whatever your session calls it. Its small tools are Node scripts in the plugin's `scripts` folder, which is
`../../scripts` from the folder this file is in. Commands below write that folder as `<scripts>`; put its full path
there.

## 1. Look first

Before your first message, read what exists: a `DESIGN.md` at the project root, stylesheets, theme or token files,
existing components, the framework in use. Never ask what the project already answers.

- A `DESIGN.md` exists: it is the design. Follow it, and ask only about what this screen adds to it.
- No `DESIGN.md`, but a consistent look in the code: that look is the starting point. Say what you found, and extend
  it unless the user wants a change.
- A look exists, with or without a `DESIGN.md`, and the user wants it improved ("more professional", "cleaner",
  "less sloppy", "it looks machine-made"): this is a rework. Read `rework.md` and follow it in place of step 3, and
  ask in step 2 only what the request and the project leave unknown about who uses the screen and for what. It
  starts by asking what the user wants to keep, and what they keep is not up for redesign.
- The user came because someone commented on a design: read `preview.md`, then go to step 6 and start with the
  comments.
- Nothing yet: the look is fully open. What the project is built with is open only when there is no project yet;
  an existing stack stays as it is.

Read `stack.md` here. In an existing project it says what to find out about the framework, styling and components,
so that what you offer later is what the stack does well. In a new project it says how to guide the user through
choosing one.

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
4. **Techniques**: what the design does beyond static layout. Read `techniques.md` and offer the two to four
   that would let this direction be felt on this stack (a texture, depth on scroll, a transition, motion in the
   components), with "none" always among them. Look a library or browser feature up before recommending it; when the session has nothing to look it
   up with, say that the suggestion is from memory and may be dated, as `techniques.md` describes. If
   you had to choose for the user, say which technique you chose, which you considered and left out, and why.

Before you offer or choose a direction, write down for yourself the predictable version: the page anyone would
expect for this subject, with its palette, its type and its headline (for a bakery: warm cream, brown and rust, a
serif, a line about fresh bread). That page is the average this skill exists to avoid. None of your options is that
page, and a direction you choose yourself is not that page, unless the user asks for it. Look for the direction in
what is particular about this product: what it does differently, how its trade really presents itself, what its
users already know and use.

Put each decision to the user through the question dialog when your session has one (a tool that puts options to
the user, such as `AskUserQuestion` or `ask_question`), otherwise in plain text:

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

Build it as a single self-contained HTML file in the project, `design/<screen>.html`, and show it in Plumb's preview,
a page on the user's machine that follows your changes and takes their comments. Read `preview.md` now: it says what
may be in `design/`, and how to start the preview and give the user its link once the file exists.

- Use realistic content: plausible names, numbers and copy, including an awkward case or two (the long name, the
  empty list, the error). A design judged with placeholder text is judged wrong.
- Declare the decided values once, as custom properties, and use only those. They become the design file. When
  the project has a token or theme file, take its values from the file and not from memory:
  `node "<scripts>/tokens.mjs" <css file>` prints them. Use them unchanged, put new ones below a
  marked line, and tell the user which you added.
- Show what matters for this screen: the states it has and how it holds up on a small screen.
- Contrast, visible focus, keyboard use and reduced motion are part of the design, not a later pass. Compute the
  contrast of every text colour on its background; do not estimate it. With Node available:
  `node "<scripts>/contrast.mjs" <text> <background> [<text> <background> ...]`.

The decisions above settle the large things. The small ones (how a block of information is held, labelled and
separated) are where a design slides back to the average without anyone noticing, so they get their own pass:

1. Before building the parts, read `unchosen.md` and build them the way it describes.
2. When the draft exists, go through it element by element and make an inventory: every container (anything with
   its own background, border or shadow), every label, every divider, every dot, icon and ornament. Beside each,
   write in a few words what it does for the reader on this screen. Reading `unchosen.md` beforehand does not
   replace this; the habits come back while building, and only a written inventory catches them. Remove or rebuild
   every entry whose only answer is that it looks designed, then tell the user in two or three lines what the pass
   removed. In a project with an existing look, the pass never removes something that is already in the product
   without asking first, and never touches what the user said to keep: those are improved in how they are carried
   out, not taken away.

## 5. Look at it, and fix what you see

You wrote the design without seeing it, and code that reads correctly often renders wrong: text that overflows,
spacing that collapses, a heading that wraps badly, two colours that fight. So the draft is not ready for the user
until you have looked at the rendered page. Read `seeing.md` for the ways to get a picture of it; one of them works
in almost every session.

1. Render the draft at a desktop width and a phone width and look at both images.
2. Judge what you see against the purpose and the decisions: is the most important thing the most prominent, does
   the type and colour match what was decided, is anything cut off, crowded, misaligned or empty, does the phone
   layout hold. Judge the picture, not your memory of the code.
3. Fix what is off, render again, and look again. Repeat until a look finds nothing you would change, or after three
   rounds, whichever comes first; then stop polishing and let the user see it.
4. Whenever a subagent tool is available, give the design to the design critic once. In Claude Code that is the
   `plumb:design-critic` agent. Elsewhere, start a subagent that can read but not edit (in Antigravity, the
   built-in `research` type) and give it, as its instructions, the text of
   `../../claude-code/agents/design-critic.md` below its front matter. Hand it the
   purpose, the decisions and the paths of the design and its screenshots. It has not sat through the conversation,
   so it sees what you no longer can. Choose the moment: when you built from decisions the user made, run it on
   this draft. When the direction is still a guess (the user skipped the questions, or this is a first proposal in
   a rework), run it later, on the first version the user has reacted to and kept, so it is not spent on a draft
   that gets thrown away; if they are happy with that first guess straight away, run it before the close.
   On a draft the user has not seen, fix what it finds that matters, then render and look once more, so the version
   they get is one you have seen. On a version they have seen, tell them what it found, and change only what they
   say yes to.

Then release the version you looked at (`preview.md`), so that people the design is shared with see it and not a
draft. Point the user to the preview again, or to the file where there is none, and tell them in a few lines what you
looked at, what you changed because of it, and anything you noticed and left for them to decide. If no
way of seeing the page worked, say that plainly, and ask the user to be your eyes with specific questions (see
`seeing.md`); never describe a look you have not seen.

## 6. Ask what to change, and listen

The process is done when the user is happy with the design, and only then: not when you run out of ideas, and not
after a set number of rounds. After every version, ask what they want changed, and keep asking until they say it is
right.

- Ask through the question dialog when it is available. Its options are two or three specific things you would
  look at next if it were yours (each a concrete change, the one you would make first marked as recommended) and
  "nothing, this is it": four at most, which is the dialog's limit. The dialog's own free-text answer is the open
  "something else", so say in the question that they can describe any change in their own words. Without the
  dialog, ask openly and mention the same two or three as examples. Offer different things each round, drawn from
  what you saw in the last render, never a fixed list.
- The user also reacts in their own words, in the conversation or as comments in the preview, and people they shared
  it with may comment there too. Read the comments at the start of every round, as `preview.md` describes. The
  user's own are requests; a comment from anyone else changes the design only after the user's yes.
- Some users watch while you work, since the owner's link updates as you save. For them, save early and often, each
  time a page that works, not one polished version at the end. A remark they make while you are in the middle of a
  round is a change request that comes first: stop what it makes pointless, do what they said, and then finish the
  rest.
- Do what they asked, all of it, and nothing they did not ask. Say back in a line what you understood before a
  large change, so a misreading costs one sentence and not one version. If a request is unclear, ask about that one
  thing. If you think a request will hurt the design, say so once with the reason and what you would do instead,
  then do what they decide.
- A change they asked for outranks a decision made earlier, including one of yours. Do not quietly restore what they
  removed in a later version.
- After each change, render and look at the part you changed, and fix only what your change broke or left wrong
  there, so you never hand back a version you have not seen. Then release it. If you or the design critic notice
  something else on the page, do not fix it, also not along with a comment you are carrying out: propose it, and let
  the user decide. Then say what changed, and ask again.

Treat a preference ("warmer", "less dense") as input. Treat a dislike of something you recommended or chose as a
fault of this skill: read `reporting-a-fault.md` and follow it. "This still looks machine-made" is always the second
kind: find which parts nobody chose, using `unchosen.md`, and rebuild those from the purpose.

## 7. Close

When the user says they are happy, take one last look and change nothing because of it: read the comments once more, so
that none is dropped unread, and run the critic if it has not run yet (step 5). If this turns anything up, list it in a
few lines and ask one question, with what you recommend: act on any of it, or close as it is. Do what they choose, and
look for nothing more. If it turns up nothing, do not ask. Then close in one message:

- Write `DESIGN.md` at the project root, in the format in `design-file.md`, so the next session keeps what was
  decided. If a `DESIGN.md` already exists, update it and keep what is still true; never overwrite one this skill
  did not write without asking. Say in a line that you wrote it.
- Stop the preview as `preview.md` says; when the design is shared or hosted, that is the user's choice. A hosted page is
  removed when it is no longer needed, so that nothing stays online by accident.
- Mention in one line that you can build the design in the project whenever they want. Do not ask it as a question
  that needs an answer and do not start. If they take it up, now or later, read `implementing.md` and follow it.

## What this skill never does

- It has no house style: no favourite typeface, palette or layout. Two projects that come through it should look
  like themselves, not like each other.
- It does not discourage a pattern for being common, only for what it does to the person using the screen.
- It does not add an effect because it is new or available. A technique is offered when the direction calls for it.
- It does not restyle parts of the project the user did not ask about.
